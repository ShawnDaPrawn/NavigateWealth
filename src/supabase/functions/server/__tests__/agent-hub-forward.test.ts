// @vitest-environment node
/**
 * The MCP addresses connectors were added with before the `agent-hub` function
 * existed: every call goes on to it, and discovery still names the address the
 * connector was given.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(),
  readErrorBody: vi.fn(),
}));
// Only "last used" is written, and losing that race is allowed.
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    from: () => ({
      update: () => ({ eq: () => ({ eq: () => ({ select: () => ({ data: [], error: null }) }) }) }),
    }),
  }),
}));

import { createAgentHubApp } from '../../agent-hub/app.ts';
import forward from '../agent-hub-forward.ts';
import { hubResourceUrl, issueConnection, vaultResourceUrl } from '../vault-connections.ts';

const METADATA = '/.well-known/oauth-protected-resource';
const hub = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const listTools = { jsonrpc: '2.0', id: 7, method: 'tools/list' };
const call = (headers: Record<string, string> = {}, body: unknown = listTools) =>
  forward.request('/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  kvStore.clear();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  // The real hub answers, at the path Supabase gives the function.
  const app = createAgentHubApp();
  hub.mockReset().mockImplementation(async (url, init) => {
    return app.request(new URL(url).pathname.replace('/functions/v1', ''), init);
  });
  vi.stubGlobal('fetch', hub);
});
afterEach(() => vi.unstubAllGlobals());

describe('the older MCP addresses', () => {
  it('give a connected agent the hub’s own answer', async () => {
    const { token } = await issueConnection({
      name: 'Claude',
      tool: 'claude',
      serviceIds: null,
      passwords: 'never',
      redirectUri: '',
      expiresInDays: 30,
    });
    const res = await call({
      Authorization: 'Bearer ' + token,
      'MCP-Protocol-Version': '2025-06-18',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');
    const { id, result } = await res.json();
    expect(id).toBe(7);
    expect(result.tools.map((t: { name: string }) => t.name)).toContain('search_skills');
    expect(hub.mock.calls[0][0]).toBe(hubResourceUrl);

    const notice = await call(
      { Authorization: 'Bearer ' + token },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
    );
    expect(notice.status).toBe(202);
    expect(await notice.text()).toBe('');
  });

  it('point a refused caller at the address it was given, never at the hub', async () => {
    const direct = await call();
    expect(direct.status).toBe(401);
    expect(await direct.json()).toEqual({ error: 'Invalid or expired token' });
    expect(direct.headers.get('WWW-Authenticate')).toBe(
      `Bearer resource_metadata="${vaultResourceUrl}${METADATA}"`,
    );
    const website = await call({ 'x-forwarded-host': 'www.navigatewealth.co' });
    expect(website.headers.get('WWW-Authenticate')).toBe(
      `Bearer resource_metadata="https://www.navigatewealth.co${METADATA}/mcp/password-vault"`,
    );
    const metadata = await forward.request(METADATA);
    expect(await metadata.json()).toMatchObject({
      resource: vaultResourceUrl,
      authorization_servers: ['https://www.navigatewealth.co'],
    });
    expect(vaultResourceUrl).toMatch(
      /^https:\/\/[a-z]+\.supabase\.co\/functions\/v1\/make-server-91ed8379\/mcp\/password-vault$/,
    );
  });

  it('pass on only what the hub reads', async () => {
    await call({
      Authorization: 'Bearer nwvc_x',
      Origin: 'https://claude.ai',
      Cookie: 'session=1',
      'x-forwarded-host': 'www.navigatewealth.co',
    });
    const sent = new Headers(hub.mock.calls[0][1].headers);
    expect([...sent.keys()].sort()).toEqual(['authorization', 'content-type', 'origin']);
    // A stream to open is refused by the hub, as before.
    expect((await forward.request('/')).status).toBe(401);
    expect(hub.mock.calls[1][1].body).toBeUndefined();
  });

  it('say the Agent Hub is unavailable when it does not answer', async () => {
    hub.mockRejectedValueOnce(new Error('connect refused'));
    const res = await call({ Authorization: 'Bearer nwvc_x' });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toEqual({ code: -32603, message: 'Agent Hub unavailable' });
  });
});
