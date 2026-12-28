/**
 * Linked knowledge sources — fetch a page on another site and turn it into
 * text an assistant can retrieve.
 *
 * Why: some facts live on someone else's site and change on their schedule,
 * not ours — the SARS income tax tables change every February. A `link`
 * knowledge entry points at the page; this module fetches it when the entry
 * is saved and again on a schedule, so nobody re-uploads the tables each year.
 *
 * Only admins can create a link, but the server is the one making the request,
 * so the URL is still checked: http(s) only, no credentials, no localhost, no
 * private / link-local IP literals, and every redirect is checked the same way.
 *
 * Budget: an Edge Function request has about two seconds of CPU. Pages are
 * capped at MAX_BYTES and turned into text with linear regex passes; PDFs are
 * capped at MAX_PDF_PAGES. A large handbook PDF belongs in a reference entry,
 * which the admin's browser extracts.
 */

import { pdfText } from './pdf-text.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';

const log = createModuleLogger('kb-link-fetcher');

const FETCH_TIMEOUT_MS = 20_000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const MAX_PDF_PAGES = 40;
/** Less readable text than this means the page renders in the browser with JavaScript. */
const MIN_TEXT_CHARS = 200;
/** Same ceiling as a reference entry's content. */
export const MAX_LINK_TEXT_CHARS = 650_000;

export class LinkFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LinkFetchError';
  }
}

export interface FetchedLink {
  /** Plain text, tables kept as `a | b | c` rows. */
  text: string;
  /** The page's own title, when it has one. */
  title: string | null;
  contentType: string;
  /** Where the content was finally served from, after redirects. */
  finalUrl: string;
}

// ============================================================================
// URL CHECKS
// ============================================================================

function isPrivateIPv4(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224 // multicast and reserved
  );
}

/**
 * Parse and check a URL an admin wants to link to. Returns the normalised URL
 * or throws a LinkFetchError whose message can be shown to the admin.
 */
export function validateLinkUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(String(raw ?? '').trim());
  } catch {
    throw new LinkFetchError('That is not a valid web address. It should start with https://');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new LinkFetchError('Only web pages (https:// or http://) can be linked.');
  }
  if (url.username || url.password) {
    throw new LinkFetchError('Web addresses with a username or password cannot be linked.');
  }
  const host = url.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    !host.includes('.')
  ) {
    throw new LinkFetchError('That address is not a public website.');
  }
  // IPv6 literals ([…]) and private IPv4 literals: a public page has a name.
  if (host.startsWith('[') || host.includes(':') || isPrivateIPv4(host)) {
    throw new LinkFetchError('That address is not a public website.');
  }
  url.hash = '';
  return url.toString();
}

// ============================================================================
// HTML → TEXT
// ============================================================================

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
  times: '×',
  divide: '÷',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
  deg: '°',
  percnt: '%',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n =
        code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/**
 * Turn a web page into retrievable text. Drops scripts, styles and site
 * chrome (navigation, header, footer); keeps headings, paragraphs, lists and
 * — the reason this exists — tables, as one `cell | cell | cell` line per row,
 * so a tax bracket stays on one line with its rate.
 */
export function htmlToText(html: string): { text: string; title: string | null } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() || null
    : null;

  let body = html;
  // Prefer the page's main content when it marks it.
  const mainStart = body.search(/<main[\s>]/i);
  const mainEnd = body.toLowerCase().lastIndexOf('</main>');
  if (mainStart >= 0 && mainEnd > mainStart) body = body.slice(mainStart, mainEnd);

  body = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|head|iframe|object)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, ' ')
    // Tables: one line per row, cells separated by pipes.
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/?(table|thead|tbody|tfoot|caption)\b[^>]*>/gi, '\n')
    // Headings and blocks start new lines; list items get a bullet.
    .replace(/<h([1-6])\b[^>]*>/gi, '\n\n')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|section|article|ul|ol|dl|dt|dd|blockquote|pre)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(body)
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t\u00a0]+/g, ' ')
        .replace(/(\s*\|\s*)+$/, '')
        .replace(/^\s*\|\s*/, '')
        .replace(/\s*\|\s*/g, ' | ')
        .trim(),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text, title };
}

// ============================================================================
// FETCH
// ============================================================================

async function readCapped(response: Response): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > MAX_BYTES) {
    throw new LinkFetchError('That page is too large to link (over 5 MB).');
  }
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new LinkFetchError('That page is too large to link (over 5 MB).');
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

export interface FetchedBytes {
  bytes: Uint8Array;
  /** The served type without parameters, lower case; '' when none was sent. */
  contentType: string;
  /** Served as a PDF, or from an address ending in .pdf. */
  isPdf: boolean;
  /** Where the content was finally served from, after redirects. */
  finalUrl: string;
}

type BeforeRequest = (url: string) => Promise<void>;

/** Requests an address, checking it and every redirect. Answers whatever the site did. */
async function openLink(
  rawUrl: string,
  method: 'GET' | 'HEAD',
  beforeRequest?: BeforeRequest,
): Promise<{ response: Response; url: string }> {
  let url = validateLinkUrl(rawUrl);
  let response: Response | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await beforeRequest?.(url);
    try {
      response = await fetch(url, {
        method,
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; KnowledgeIndexer/1.0)',
          Accept: 'text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5',
        },
      });
    } catch (err) {
      log.warn('Linked page fetch failed', { url, error: getErrMsg(err) });
      throw new LinkFetchError(
        err instanceof Error && err.name === 'TimeoutError'
          ? 'The site took too long to answer.'
          : 'The site could not be reached.',
      );
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new LinkFetchError('The site redirected without saying where to.');
      url = validateLinkUrl(new URL(location, url).toString());
      continue;
    }
    break;
  }
  if (!response || (response.status >= 300 && response.status < 400)) {
    throw new LinkFetchError('The site redirected too many times.');
  }
  return { response, url };
}

const servedType = (response: Response): string =>
  (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();

/** What a site says about the file at an address, without downloading it. */
export async function fetchLinkHead(
  rawUrl: string,
  beforeRequest?: BeforeRequest,
): Promise<{ status: number; contentType: string; lastModified: Date | null }> {
  const { response } = await openLink(rawUrl, 'HEAD', beforeRequest);
  await response.body?.cancel();
  const modified = new Date(response.headers.get('last-modified') ?? '');
  return {
    status: response.status,
    contentType: servedType(response),
    lastModified: Number.isNaN(modified.getTime()) ? null : modified,
  };
}

/**
 * The checked download on its own: the address and every redirect checked,
 * a timeout, and the size cap. For a caller that reads the file itself, such
 * as the fund library's fact sheet reader. `beforeRequest` is asked about each
 * address, redirects included, before it is requested; what it throws ends the
 * download and reaches the caller as it is.
 */
export async function fetchLinkedBytes(
  rawUrl: string,
  beforeRequest?: BeforeRequest,
): Promise<FetchedBytes> {
  const { response, url } = await openLink(rawUrl, 'GET', beforeRequest);
  if (!response.ok) {
    await response.body?.cancel();
    throw new LinkFetchError(
      `The site answered ${response.status}${response.statusText ? ` ${response.statusText}` : ''}.`,
    );
  }

  const contentType = servedType(response);
  const bytes = await readCapped(response);
  const isPdf =
    contentType === 'application/pdf' || new URL(url).pathname.toLowerCase().endsWith('.pdf');
  return { bytes, contentType, isPdf, finalUrl: url };
}

/**
 * Fetch a linked page and return its text. Throws LinkFetchError with a
 * message fit for the admin when the page cannot be used.
 */
export async function fetchLinkedSource(rawUrl: string): Promise<FetchedLink> {
  const { bytes, contentType, isPdf, finalUrl: url } = await fetchLinkedBytes(rawUrl);

  let text: string;
  let title: string | null = null;
  if (isPdf) {
    try {
      const pdf = await pdfText(bytes, 1, MAX_PDF_PAGES);
      if (pdf.pages > MAX_PDF_PAGES) {
        throw new LinkFetchError(
          `That PDF has ${pdf.pages} pages; a linked PDF can have at most ${MAX_PDF_PAGES}. ` +
            'Download it and add it as an Adviser reference entry instead.',
        );
      }
      text = pdf.text;
    } catch (err) {
      if (err instanceof LinkFetchError) throw err;
      log.warn('Linked PDF could not be read', { url, error: getErrMsg(err) });
      throw new LinkFetchError('That PDF could not be read.');
    }
  } else if (
    contentType === '' ||
    contentType.startsWith('text/') ||
    contentType.includes('html') ||
    contentType.includes('xml')
  ) {
    const raw = new TextDecoder().decode(bytes);
    if (contentType === 'text/plain') {
      text = raw.trim();
    } else {
      ({ text, title } = htmlToText(raw));
    }
  } else {
    throw new LinkFetchError(`That address serves ${contentType}, not a web page or PDF.`);
  }

  if (text.length < MIN_TEXT_CHARS) {
    throw new LinkFetchError(
      'That page has almost no readable text. It may only show its content with JavaScript — try linking to a PDF or a printable version instead.',
    );
  }
  if (text.length > MAX_LINK_TEXT_CHARS) text = text.slice(0, MAX_LINK_TEXT_CHARS);

  return {
    text,
    title,
    contentType: isPdf ? 'application/pdf' : contentType || 'text/html',
    finalUrl: url,
  };
}
