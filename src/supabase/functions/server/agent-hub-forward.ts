/**
 * The MCP addresses from before the Agent Hub had a function of its own.
 *
 * Connectors added with `/mcp/password-vault`, on this function or through the
 * website, keep the address they have: each call goes on, unread, to the
 * `agent-hub` function, which checks the agent's token and answers. Two things
 * are answered here, because an MCP client stops when the `resource` it reads
 * is not the address it was given: where to sign in, and the pointer to that
 * on a refusal.
 */
import { Hono, type Context } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { hubResourceUrl, vaultResourceUrl } from './vault-connections.ts';

const log = createModuleLogger('agent-hub-forward');
const app = new Hono();

const METADATA_PATH = '/.well-known/oauth-protected-resource';
const websiteMetadataUrl =
  'https://www.navigatewealth.co/.well-known/oauth-protected-resource/mcp/password-vault';

/** What the hub reads from a call. Nothing else is passed on. */
const REQUEST_HEADERS = [
  'accept',
  'authorization',
  'content-type',
  'mcp-protocol-version',
  'origin',
  'x-request-id',
];
const RESPONSE_HEADERS = ['allow', 'cache-control', 'content-type'];
const TIMEOUT_MS = 60_000;

/** True when the call came through the website's vercel.json rewrite, not directly. */
const viaWebsite = (c: Context) => c.req.header('x-forwarded-host') === 'www.navigatewealth.co';

// Protected-resource metadata (RFC 9728). The website address keeps its static
// copy (public/vault-resource.json).
app.get(METADATA_PATH, (c) =>
  c.json({
    resource: vaultResourceUrl,
    authorization_servers: ['https://www.navigatewealth.co'],
    scopes_supported: ['vault'],
    bearer_methods_supported: ['header'],
  }),
);

function pick(from: Headers, names: string[]) {
  const headers = new Headers();
  for (const name of names) {
    const value = from.get(name);
    if (value !== null) headers.set(name, value);
  }
  return headers;
}

app.all('/', async (c) => {
  const { method, headers } = c.req.raw;
  let answer: Response;
  try {
    answer = await fetch(hubResourceUrl, {
      method,
      headers: pick(headers, REQUEST_HEADERS),
      body: method === 'GET' || method === 'HEAD' ? undefined : await c.req.arrayBuffer(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error: unknown) {
    log.error('The agent-hub function did not answer', {
      error: error instanceof Error ? error.message : String(error),
    });
    return c.json(
      { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Agent Hub unavailable' } },
      502,
    );
  }
  const passed = pick(answer.headers, RESPONSE_HEADERS);
  if (answer.headers.has('www-authenticate'))
    passed.set(
      'WWW-Authenticate',
      'Bearer resource_metadata="' +
        (viaWebsite(c) ? websiteMetadataUrl : vaultResourceUrl + METADATA_PATH) +
        '"',
    );
  return new Response(answer.body, { status: answer.status, headers: passed });
});

export default app;
