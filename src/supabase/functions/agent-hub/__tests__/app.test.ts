// @vitest-environment node
/**
 * The Agent Hub's own function: discovery, the token check and the assistants'
 * own pages. What each tool does is covered where the server lives
 * (`server/__tests__/password-vault-*.contract.test.ts`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from '../../server/__tests__/helpers/contract-harness.ts';

vi.mock('../../server/kv_store.tsx', async () =>
  (await import('../../server/__tests__/helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../../server/admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(),
  readErrorBody: vi.fn(),
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    from: () => ({
      update: () => ({ eq: () => ({ eq: () => ({ select: () => ({ data: [], error: null }) }) }) }),
    }),
  }),
}));

import { createAgentHubApp } from '../app.ts';
import { hubResourceUrl, issueConnection } from '../../server/vault-connections.ts';

/** The app as it starts with these environment variables. */
function appWith(env: Record<string, string>) {
  vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] } });
  return createAgentHubApp();
}
const app = appWith({});
const mcp = (headers: Record<string, string> = {}, body: unknown = {}) =>
  app.request('/agent-hub/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const listTools = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

async function agentToken() {
  const issued = await issueConnection({
    name: 'Claude',
    tool: 'claude',
    serviceIds: null,
    passwords: 'never',
    redirectUri: '',
    expiresInDays: 30,
  });
  return issued.token!;
}

beforeEach(() => kvStore.clear());

describe('the agent-hub function', () => {
  it('says it is up without a token', async () => {
    const res = await app.request('/agent-hub/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'healthy', service: 'agent-hub' });
  });

  it('tells an agent where to sign in, under the address it called', async () => {
    // An MCP client stops when `resource` is not the address it was given.
    const refused = await mcp({}, listTools);
    expect(refused.status).toBe(401);
    const metadata = /resource_metadata="([^"]+)"/.exec(refused.headers.get('WWW-Authenticate')!)!;
    expect(metadata[1]).toBe(hubResourceUrl + '/.well-known/oauth-protected-resource');

    const path = new URL(metadata[1]).pathname.replace('/functions/v1', '');
    const res = await app.request(path);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      resource: hubResourceUrl,
      authorization_servers: ['https://www.navigatewealth.co'],
    });
  });

  it('runs nothing for a caller without an agent token', async () => {
    for (const authorization of ['', 'Bearer eyJhbGciOiJIUzI1NiJ9.anon.key', 'Bearer nwvc_x']) {
      const res = await mcp(authorization ? { Authorization: authorization } : {}, listTools);
      expect(res.status, authorization).toBe(401);
      expect(await res.json()).toEqual({ error: 'Invalid or expired token' });
    }
  });

  it('serves the tools to a connected agent, and stops when all agents are paused', async () => {
    const Authorization = 'Bearer ' + (await agentToken());
    const init = await mcp({ Authorization }, { ...listTools, method: 'initialize' });
    expect((await init.json()).result.serverInfo.name).toBe('navigate-wealth-agent-hub');
    const res = await mcp({ Authorization }, listTools);
    expect(res.status).toBe(200);
    const names = (await res.json()).result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain('search_skills');
    // This agent may never receive passwords.
    expect(names).not.toContain('get_login');

    kvStore.set('pvault-settings:global', { aiPaused: true });
    expect((await mcp({ Authorization }, listTools)).status).toBe(403);
  });

  it("answers an assistant's own page, and no other site, once origins are listed", async () => {
    const strict = appWith({ NW_ALLOWED_ORIGINS: 'https://www.navigatewealth.co' });
    const preflight = (origin: string) =>
      strict.request('/agent-hub/mcp', {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'authorization,mcp-protocol-version',
        },
      });
    const claude = await preflight('https://claude.ai');
    expect(claude.headers.get('Access-Control-Allow-Origin')).toBe('https://claude.ai');
    expect(claude.headers.get('Access-Control-Allow-Headers')).toContain('MCP-Protocol-Version');
    const other = await preflight('https://example.org');
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('refuses a body larger than anything an agent sends', async () => {
    const res = await mcp({ 'Content-Length': String(300 * 1024) });
    expect(res.status).toBe(413);
  });
});
