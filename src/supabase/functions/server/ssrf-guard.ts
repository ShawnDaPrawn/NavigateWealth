/**
 * What somebody else names, the server asks for only on the public internet.
 *
 * An address that a person, an agent, a feed or a page gives can point inwards: at this
 * machine (http://127.0.0.1:<port>/), at the cloud's metadata (http://169.254.169.254/) or
 * at a private network. `fetchPublic` asks for such an address. It checks the address,
 * every redirect and, where the runtime can look names up, what the name stands for.
 * `readUpTo` reads the answer up to a size.
 *
 * What it cannot rule out is a name that answers with a public address when it is looked up
 * here and with an inner one a moment later. So a route that fetches for somebody also asks
 * who they are, or has a fixed list of sites.
 */

/** Names of this machine or this network. The full stop at the end means the same name. */
function isInnerName(host: string): boolean {
  const name = host.replace(/\.$/, '');
  return !name.includes('.') || /\.(localhost|localdomain|local|internal)$/.test(name);
}

function isPrivateIPv4(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const o = m.slice(1).map(Number);
  if (o.some((n) => n > 255)) return true; // malformed → treat as unsafe
  const [a, b, c] = o;
  return (
    a === 0 || // 0.0.0.0/8
    a === 127 || // loopback
    a === 10 || // 10.0.0.0/8
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12
    (a === 192 && b === 168) || // 192.168.0.0/16
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24, set aside; one cloud keeps its metadata there
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15, for trials inside a network
    (a === 169 && b === 254) || // link-local incl. 169.254.169.254 metadata
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT 100.64.0.0/10
    a >= 224 // multicast / reserved
  );
}

/**
 * `host` as a URL gives it: an address of IPv6 stands in brackets, which a name such as
 * fda.gov never does. Public ones start with 2 or 3, save for two old ways to wrap an IPv4
 * address, which can be an inner one: 2002 (6to4) and 2001:0 (Teredo). One that starts with
 * 64:ff9b stands for the IPv4 address in its last two groups.
 */
function isPrivateIPv6(host: string): boolean {
  if (!host.startsWith('[')) return false;
  const address = host.slice(1, -1);
  const translated = /^64:ff9b::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(address);
  if (!translated) return !/^(?!2002:|2001:0?:)[23][0-9a-f]{3}:/.test(address);
  const [high, low] = translated.slice(1).map((group) => parseInt(group, 16));
  return isPrivateIPv4([high >> 8, high & 255, low >> 8, low & 255].join('.'));
}

/** An address in numbers, and not a name. */
const isInNumbers = (host: string) =>
  host.startsWith('[') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);

/**
 * Throws if `rawUrl` is not safe to fetch from the server. Returns the parsed
 * URL on success.
 */
export function assertPublicHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http(s) URLs are allowed');
  }

  const host = parsed.hostname.toLowerCase();
  if (isPrivateIPv4(host) || isPrivateIPv6(host)) {
    throw new Error('URL host resolves to a private or reserved address');
  }
  if (!isInNumbers(host) && isInnerName(host)) {
    throw new Error('URL host is not allowed');
  }

  return parsed;
}

/** Require HTTPS for destinations that receive application data. */
export function assertPublicHttpsUrl(rawUrl: string): URL {
  const parsed = assertPublicHttpUrl(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only https URLs are allowed');
  }
  return parsed;
}

/** Non-throwing variant. */
export function isPublicHttpUrl(rawUrl: string): boolean {
  try {
    assertPublicHttpUrl(rawUrl);
    return true;
  } catch {
    return false;
  }
}

type ResolveDns = (query: string, recordType: 'A' | 'AAAA') => Promise<string[]>;

const nameResolver = () =>
  (globalThis as { Deno?: { resolveDns?: ResolveDns } }).Deno?.resolveDns ?? null;

async function addressesOf(host: string, resolveDns: ResolveDns): Promise<string[]> {
  const answers = await Promise.allSettled(
    (['A', 'AAAA'] as const).map(async (type) => resolveDns(host, type)),
  );
  return answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []));
}

function assertPublicAddresses(addresses: string[]): void {
  for (const address of addresses) {
    assertPublicHttpUrl(`http://${address.includes(':') ? `[${address}]` : address}/`);
  }
}

/**
 * Resolve a hostname immediately before a server-side fetch and reject any
 * private/reserved answer. Fetches must still disable automatic redirects.
 *
 * For a request that carries application data: no answer is a refusal too.
 */
export async function assertPublicHttpUrlResolved(rawUrl: string): Promise<URL> {
  const parsed = assertPublicHttpUrl(rawUrl);
  if (isInNumbers(parsed.hostname)) return parsed;

  const resolveDns = nameResolver();
  if (!resolveDns) throw new Error('DNS safety validation is unavailable');

  const addresses = await addressesOf(parsed.hostname, resolveDns);
  if (addresses.length === 0) throw new Error('URL host could not be resolved');
  assertPublicAddresses(addresses);
  return parsed;
}

/** How long `fetchPublic` waits to hear what a name stands for. */
const LOOKUP_MS = 2_000;

/** For a request that carries nothing of ours: without an answer, the request goes ahead. */
async function refuseInner(url: string): Promise<void> {
  const { hostname } = assertPublicHttpUrl(url);
  const resolveDns = nameResolver();
  if (!resolveDns || isInNumbers(hostname)) return;
  let late: ReturnType<typeof setTimeout> | undefined;
  const noAnswer = new Promise<string[]>((answer) => {
    late = setTimeout(answer, LOOKUP_MS, []);
  });
  const addresses = await Promise.race([addressesOf(hostname, resolveDns), noAnswer]);
  clearTimeout(late);
  assertPublicAddresses(addresses);
}

const MAX_REDIRECTS = 5;

/**
 * Ask for an address that somebody else named. Throws when it, or one that it redirects to,
 * is not public. `headers` go to every address on the way, so they may hold no key.
 * `timeoutMs` is for the whole of it, reading the answer included.
 */
export async function fetchPublic(
  rawUrl: string,
  {
    method = 'GET',
    headers,
    timeoutMs = 15_000,
  }: { method?: 'GET' | 'HEAD'; headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<Response> {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = rawUrl;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    await refuseInner(url);
    const response = await fetch(url, { method, headers, redirect: 'manual', signal });
    const next =
      response.status >= 300 && response.status < 400 && response.headers.get('location');
    if (!next) return response;
    await response.body?.cancel();
    url = new URL(next, url).toString();
  }
  throw new Error('The address redirected too many times');
}

/**
 * The answer's bytes, or an error as soon as there are more than `maxBytes`. The length that
 * the other side gives is only good for refusing early.
 */
export async function readUpTo(
  response: Response,
  maxBytes: number,
  tooLarge: () => Error = () => new Error('The file is larger than the limit'),
): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(response.headers.get('content-length') ?? '0') > maxBytes) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const parts: Uint8Array[] = [];
  let length = 0;
  const reader = response.body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
    length += next.value.byteLength;
    if (length > maxBytes) {
      await reader?.cancel();
      throw tooLarge();
    }
    parts.push(next.value);
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}

/** A page or a feed is seldom larger than one megabyte. */
const MAX_TEXT_BYTES = 5 * 1024 * 1024;

/** The answer's text, for a page or a feed. */
export const readText = async (response: Response): Promise<string> =>
  new TextDecoder().decode(await readUpTo(response, MAX_TEXT_BYTES));
