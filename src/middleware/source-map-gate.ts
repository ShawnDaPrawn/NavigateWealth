/**
 * Source maps are for the Issues screen, not for visitors.
 *
 * The build writes `/assets/<chunk>.js.map` beside every chunk so the Edge
 * Function can turn a minified stack trace back into file names and lines
 * (src/supabase/functions/server/quality-issue-sourcemaps.ts). A map names
 * every source file and identifier in the app, so this answers 404 for every
 * `.map` on the site unless the request carries a grant, and it asks the Edge
 * Function whether the grant is real. Vercel holds no secret for this.
 *
 * FAIL CLOSED. No grant, a grant the function does not recognise, a function
 * that is down or slow, an exception: all 404. The only way a map is served is
 * a 204 from the function for this exact path.
 *
 * Standard Web APIs only (see middleware.ts).
 */

export const SOURCE_MAP_GRANT_HEADER = 'x-nw-sourcemap-grant';

const VERIFY_URL =
  'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379/quality-issues/sourcemap-grant/verify';
const VERIFY_TIMEOUT_MS = 3000;

/** Every source map, wherever the build put it. */
export function isSourceMapPath(pathname: string): boolean {
  return pathname.toLowerCase().endsWith('.map');
}

function notFound(): Response {
  return new Response('Not found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/**
 * `undefined` lets the request through to the static file. Anything else is
 * the response.
 */
export async function guardSourceMap(
  request: Request,
  pathname: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Response | undefined> {
  try {
    if (request.method !== 'GET') return notFound();
    const grant = request.headers.get(SOURCE_MAP_GRANT_HEADER);
    if (!grant || grant.length > 160) return notFound();

    const verdict = await fetchImpl(VERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grant, path: pathname }),
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    return verdict.status === 204 ? undefined : notFound();
  } catch {
    return notFound();
  }
}
