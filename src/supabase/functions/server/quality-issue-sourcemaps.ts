/**
 * Readable stack traces: turning `index-BBgzBe3P.js:1:48213` back into
 * `src/components/…/ClientList.tsx:42`.
 *
 * HOW THE MAPS ARE KEPT PRIVATE
 * The production build writes a source map beside every chunk
 * (`/assets/<chunk>.js.map`), without the source text in it, and with no
 * pointer from the chunk, so a browser never asks for one. A map still gives
 * away file names and identifiers, so nobody outside may download it:
 * `middleware.ts` answers 404 for every `.map` unless the request carries a
 * grant, and it asks THIS server whether the grant is real
 * (`POST /quality-issues/sourcemap-grant/verify`).
 *
 * A grant is `<expiry>.<signature>`: an HMAC over the map's path and a
 * one-minute expiry. The signing key is derived from the service-role key and
 * never leaves this function, so there is no secret to copy into Vercel and
 * nothing to rotate in two places. No environment, no grant: every map stays
 * 404.
 *
 * WHAT IS FETCHED
 * The stack comes from a browser, and the signed-out report route is open to
 * anyone, so the script URLs in it are untrusted. Only `https://<our site>/
 * assets/<name>.js` is ever turned into a request. Anything else is left as
 * the browser printed it.
 *
 * WHY AT INGEST
 * Vercel serves only the current build's files. A map for last week's build
 * is gone, so a stack is mapped when its report arrives, once, and the result
 * is stored on the event. A report from a build that has since been replaced
 * keeps its raw stack.
 */

import {
  asSourceMap,
  lookupOriginalPositions,
  type OriginalPosition,
  type SourceMapData,
} from '../../../shared/quality/sourceMapLookup.ts';
import {
  culpritOf,
  isInAppSource,
  normalizeSourcePath,
  parseStackFrames,
  type StackFrame,
} from '../../../shared/quality/stackFrames.ts';

export const SOURCE_MAP_GRANT_HEADER = 'x-nw-sourcemap-grant';

const GRANT_TTL_MS = 60_000;
const GRANT_LABEL = 'nw-sourcemap-grant-v1';
/** The only maps a grant can ever name. */
const MAP_PATH = /^\/assets\/[A-Za-z0-9._-]{1,150}\.js\.map$/;
const SCRIPT_PATH = /^\/assets\/[A-Za-z0-9._-]{1,150}\.js$/;

/** The largest map in the 2026-12 build is 1.1 MB without its sources. */
const MAX_MAP_BYTES = 8 * 1024 * 1024;
const MAP_FETCH_TIMEOUT_MS = 4000;
const MAX_MAPS_PER_STACK = 4;
const MAX_CACHED_MAPS = 6;
const MISSING_MAP_TTL_MS = 5 * 60_000;
/** Map downloads one isolate may start in a minute. Cached maps are free. */
const MAX_FETCHES_PER_MINUTE = 20;

const encoder = new TextEncoder();

function toBase64Url(bytes: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): ArrayBuffer | null {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
  } catch {
    return null;
  }
}

let _key: Promise<CryptoKey | null> | undefined;

function grantKey(): Promise<CryptoKey | null> {
  if (_key) return _key;
  _key = (async () => {
    const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!secret) return null;
    const hmac = { name: 'HMAC', hash: 'SHA-256' };
    const root = await crypto.subtle.importKey('raw', encoder.encode(secret), hmac, false, [
      'sign',
    ]);
    // A key of its own, so a grant says nothing about the key it came from.
    const derived = await crypto.subtle.sign('HMAC', root, encoder.encode(GRANT_LABEL));
    return crypto.subtle.importKey('raw', derived, hmac, false, ['sign', 'verify']);
  })().catch(() => null);
  return _key;
}

/** A grant to download one map for the next minute, or null outside the Edge Function. */
export async function mintSourceMapGrant(
  mapPath: string,
  now = Date.now(),
): Promise<string | null> {
  if (!MAP_PATH.test(mapPath)) return null;
  const key = await grantKey();
  if (!key) return null;
  const expires = now + GRANT_TTL_MS;
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${expires}\n${mapPath}`));
  return `${expires}.${toBase64Url(signature)}`;
}

/** Whether `grant` was minted here, for this path, and has not expired. */
export async function verifySourceMapGrant(
  grant: unknown,
  mapPath: unknown,
  now = Date.now(),
): Promise<boolean> {
  if (typeof grant !== 'string' || typeof mapPath !== 'string') return false;
  if (grant.length > 160 || !MAP_PATH.test(mapPath)) return false;
  const [expiresText, signatureText, ...rest] = grant.split('.');
  if (rest.length > 0 || !/^\d{13}$/.test(expiresText ?? '')) return false;
  const expires = Number(expiresText);
  if (expires < now || expires > now + GRANT_TTL_MS) return false;
  const signature = fromBase64Url(signatureText ?? '');
  if (!signature) return false;
  const key = await grantKey();
  if (!key) return false;
  try {
    return await crypto.subtle.verify(
      'HMAC',
      key,
      signature,
      encoder.encode(`${expiresText}\n${mapPath}`),
    );
  } catch {
    return false;
  }
}

/** The origins this site is served from: the configured one, with and without `www.`. */
function siteOrigins(): Set<string> {
  const origins = new Set<string>();
  try {
    const site = new URL(Deno.env.get('SITE_URL') || 'https://www.navigatewealth.co');
    if (site.protocol !== 'https:') return origins;
    const bare = site.hostname.replace(/^www\./, '');
    origins.add(`https://${bare}`);
    origins.add(`https://www.${bare}`);
  } catch {
    // A malformed SITE_URL means no origin is trusted, and nothing is fetched.
  }
  return origins;
}

/**
 * The map URL for a script URL from a stack, or null when the script is not
 * one of this site's own chunks. Exported for tests: this is the line between
 * a stack trace and a request this server makes.
 */
export function sourceMapUrlFor(scriptUrl: string): { url: string; path: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(scriptUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port)
    return null;
  if (parsed.search || parsed.hash) return null;
  if (!siteOrigins().has(parsed.origin)) return null;
  if (!SCRIPT_PATH.test(parsed.pathname)) return null;
  const path = `${parsed.pathname}.map`;
  return { url: `${parsed.origin}${path}`, path };
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const cache = new Map<string, { map: SourceMapData | null; at: number }>();
let fetchWindowStartedAt = 0;
let fetchesInWindow = 0;

/** Test seam. */
export function __resetSourceMapsForTests(): void {
  cache.clear();
  fetchWindowStartedAt = 0;
  fetchesInWindow = 0;
  _key = undefined;
}

function remember(url: string, map: SourceMapData | null): SourceMapData | null {
  cache.delete(url);
  cache.set(url, { map, at: Date.now() });
  while (cache.size > MAX_CACHED_MAPS) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return map;
}

/** The source map for one of our chunks, or null. Never throws. */
export async function loadSourceMap(
  scriptUrl: string,
  fetchImpl: FetchLike = fetch,
): Promise<SourceMapData | null> {
  const target = sourceMapUrlFor(scriptUrl);
  if (!target) return null;

  const cached = cache.get(target.url);
  // A chunk's name carries a hash of its content, so a map never changes. A
  // miss is retried later: the deploy may not have finished.
  if (cached && (cached.map || Date.now() - cached.at < MISSING_MAP_TTL_MS)) return cached.map;

  const now = Date.now();
  if (now - fetchWindowStartedAt > 60_000) {
    fetchWindowStartedAt = now;
    fetchesInWindow = 0;
  }
  if (fetchesInWindow >= MAX_FETCHES_PER_MINUTE) return null;
  fetchesInWindow += 1;

  try {
    const grant = await mintSourceMapGrant(target.path);
    if (!grant) return null;
    const response = await fetchImpl(target.url, {
      headers: { [SOURCE_MAP_GRANT_HEADER]: grant, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(MAP_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return remember(target.url, null);
    if (Number(response.headers.get('content-length') ?? 0) > MAX_MAP_BYTES) {
      return remember(target.url, null);
    }
    const text = await response.text();
    if (text.length > MAX_MAP_BYTES) return remember(target.url, null);
    return remember(target.url, asSourceMap(JSON.parse(text)));
  } catch {
    return remember(target.url, null);
  }
}

export interface ReadableStack {
  frames: StackFrame[];
  /** The top frame in our own code, e.g. `src/x.tsx:42 in saveNote`. */
  culprit?: string;
}

/**
 * Map a browser stack back to source files. Resolves to null when nothing
 * could be mapped (not our bundle, a build that is gone, no stack), so the
 * caller keeps the raw text. Never throws.
 */
export async function symbolicateStack(
  stack: string | undefined,
  fetchImpl: FetchLike = fetch,
): Promise<ReadableStack | null> {
  try {
    const raw = parseStackFrames(stack);
    if (raw.length === 0) return null;

    const scripts = [...new Set(raw.map((frame) => frame.file))]
      .filter((file) => sourceMapUrlFor(file) !== null)
      .slice(0, MAX_MAPS_PER_STACK);
    if (scripts.length === 0) return null;

    const original = new Map<number, OriginalPosition>();
    await Promise.all(
      scripts.map(async (script) => {
        const map = await loadSourceMap(script, fetchImpl);
        if (!map) return;
        const indexes = raw.flatMap((frame, index) => (frame.file === script ? [index] : []));
        const found = lookupOriginalPositions(
          map,
          indexes.map((index) => raw[index]),
        );
        found.forEach((position, at) => {
          if (position) original.set(indexes[at], position);
        });
      }),
    );
    if (original.size === 0) return null;

    const frames: StackFrame[] = raw.map((frame, index) => {
      const position = original.get(index);
      if (!position) {
        return {
          function: frame.function,
          file: frame.file.slice(0, 300),
          line: frame.line,
          column: frame.column,
          inApp: false,
          mapped: false,
        };
      }
      const file = normalizeSourcePath(position.source);
      return {
        // A minified name ("Xe") says nothing. The caller's frame points at
        // the call, and the map names the identifier there: that is this
        // function's real name.
        function: original.get(index + 1)?.name,
        file,
        line: position.line,
        column: position.column,
        inApp: isInAppSource(file),
        mapped: true,
      };
    });
    return { frames, culprit: culpritOf(frames) };
  } catch {
    return null;
  }
}
