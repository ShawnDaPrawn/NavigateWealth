// @vitest-environment node
/**
 * An agent stays signed in for as long as its connection lasts.
 *
 * Until 2026-12-27 a sign-in ended after 30 days with no way to renew it, while
 * the Agents screen went on showing the connection as active for the year the
 * owner had chosen. Claude was refused from 26 December, silently.
 */
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const h = await import('./helpers/contract-harness.ts');
  return {
    requireSuperAdmin: h.makeRoleGate(['super_admin'], 'FORBIDDEN', 'client'),
    requireAuth: h.makeRoleGate(['super_admin', 'admin', 'adviser'], 'FORBIDDEN', 'adviser'),
  };
});
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
vi.mock('../vault-unlock.ts', () => ({
  requireUnlocked: (_c: unknown, next: () => Promise<void>) => next(),
}));
const keyRpc = vi.hoisted(() => vi.fn());
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/vault-db-mock.ts')).makeVaultDbMock(keyRpc),
);
// Single-use redemption is a conditional delete in Postgres; here the KV mock stands in.
vi.mock('../repositories/broker-ops.ts', async (original) => {
  const real = await original<typeof import('../repositories/broker-ops.ts')>();
  return {
    ...real,
    takeGrant: async (id: string) => {
      const row = await real.grants.get(id);
      if (row) await real.grants.remove(id);
      return row;
    },
  };
});
import mcp from '../password-vault-mcp.ts';
import consentRoutes from '../broker-ops-admin.ts';
import tokenEndpoint from '../broker-ops-token.ts';
import { connections } from '../repositories/vault-store.ts';
import { hubResourceUrl, patchConnection, updateConnection } from '../vault-connections.ts';
import { admin } from './helpers/vault-agents.ts';

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const DAY = 86400000;
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const askForToken = (fields: Record<string, string>) =>
  tokenEndpoint.request('/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
  });

/** What the hub answers to a call with this token. */
const callHub = async (token: string) =>
  (
    await mcp.request('/', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
  ).status;

async function connectAgent(expiresInDays = 365) {
  const issued = await admin('/connections', 'POST', {
    name: 'Claude',
    tool: 'claude',
    serviceIds: null,
    passwords: 'never',
    redirectUri: CALLBACK,
    expiresInDays,
  });
  expect(issued.status).toBe(201);
  return { id: issued.json.connection.id as string, secret: issued.json.clientSecret as string };
}

/** The agent asks, a super admin approves, and the agent collects its tokens. */
async function signIn({ id, secret }: { id: string; secret: string }) {
  const verifier = 'v'.repeat(64);
  const approved = await request(consentRoutes, '/consent/approve', {
    method: 'POST',
    as: 'super_admin',
    body: {
      client_id: id,
      redirect_uri: CALLBACK,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      response_type: 'code',
      resource: hubResourceUrl,
      // Claude adds offline_access because the issuer's metadata lists it.
      scope: 'vault offline_access',
    },
  });
  expect(approved.status).toBe(200);
  const response = await askForToken({
    grant_type: 'authorization_code',
    client_id: id,
    client_secret: secret,
    redirect_uri: CALLBACK,
    code_verifier: verifier,
    code: new URL((await approved.json()).redirect).searchParams.get('code')!,
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
}

const renew = (id: string, client_secret: string, refresh_token: string, more = {}) =>
  askForToken({
    grant_type: 'refresh_token',
    client_id: id,
    client_secret,
    refresh_token,
    ...more,
  });
const listed = async (id: string) =>
  ((await admin('/connections')).json.items as { id: string }[]).find((row) => row.id === id);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-11-26T11:49:30Z') });
  kvStore.clear();
  vi.clearAllMocks();
  keyRpc.mockResolvedValue({ data: randomBytes(32).toString('base64') });
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('an agent’s sign-in', () => {
  it('is renewed by the agent after 30 days, with nobody signing it in again', async () => {
    const agent = await connectAgent();
    const first = await signIn(agent);
    expect(first.expires_in).toBe(30 * 86400);
    expect(await callHub(first.access_token)).toBe(200);

    later(30 * DAY + 60000);
    expect(await callHub(first.access_token)).toBe(401);
    const response = await renew(agent.id, agent.secret, first.refresh_token);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const second = await response.json();
    expect(second).toMatchObject({
      token_type: 'Bearer',
      expires_in: 30 * 86400,
      // Some clients drop a refresh token that a renewal does not repeat.
      refresh_token: first.refresh_token,
    });
    expect(await callHub(second.access_token)).toBe(200);
    expect(await callHub(first.access_token)).toBe(401);
  });

  it('ends with the connection, not after it', async () => {
    const agent = await connectAgent(35);
    const { refresh_token } = await signIn(agent);
    later(30 * DAY);
    const last = await (await renew(agent.id, agent.secret, refresh_token)).json();
    expect(last.expires_in).toBe(5 * 86400);
    later(5 * DAY);
    expect(await callHub(last.access_token)).toBe(401);
    const refused = await renew(agent.id, agent.secret, refresh_token);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: 'invalid_grant' });
  });

  it('is not renewed for anyone without its own client secret and refresh token', async () => {
    const agent = await connectAgent();
    const other = await connectAgent();
    const { refresh_token, access_token } = await signIn(agent);
    const theirs = await signIn(other);
    for (const attempt of [
      renew(agent.id, 'not-the-secret', refresh_token),
      renew(agent.id, agent.secret, 'not-the-token'),
      renew(agent.id, agent.secret, ''),
      renew(agent.id, agent.secret, access_token),
      renew(agent.id, agent.secret, theirs.refresh_token),
      renew(other.id, other.secret, refresh_token),
      renew(agent.id, agent.secret, refresh_token, { resource: 'https://example.com/mcp' }),
    ])
      expect((await attempt).status).toBe(400);
    // None of that cost either agent its access.
    expect(await callHub(access_token)).toBe(200);
    expect(await callHub(theirs.access_token)).toBe(200);
    expect(
      (await renew(agent.id, agent.secret, refresh_token, { resource: hubResourceUrl })).status,
    ).toBe(200);
  });

  it('cannot be renewed once a super admin disconnects the agent', async () => {
    const agent = await connectAgent();
    const { refresh_token, access_token } = await signIn(agent);
    expect((await admin(`/connections/${agent.id}/revoke`, 'POST')).status).toBe(200);
    expect(await callHub(access_token)).toBe(401);
    expect((await renew(agent.id, agent.secret, refresh_token)).status).toBe(400);
    expect(await connections.get(agent.id)).not.toHaveProperty('refreshHash');
  });

  it('gives a paused agent nothing until it is resumed, and does not sign it out', async () => {
    const agent = await connectAgent();
    const { refresh_token } = await signIn(agent);
    await admin(`/connections/${agent.id}`, 'PUT', { status: 'paused' });
    const { access_token } = await (await renew(agent.id, agent.secret, refresh_token)).json();
    expect(await callHub(access_token)).toBe(403);
    await admin(`/connections/${agent.id}`, 'PUT', { status: 'active' });
    expect(await callHub(access_token)).toBe(200);
  });

  it('keeps several renewals at once working, then drops the tokens they replaced', async () => {
    const agent = await connectAgent();
    const { refresh_token, access_token } = await signIn(agent);
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => renew(agent.id, agent.secret, refresh_token)),
    );
    const tokens = await Promise.all(answers.map(async (a) => (await a.json()).access_token));
    expect(new Set(tokens).size).toBe(5);
    expect(await Promise.all([access_token, ...tokens].map(callHub))).toEqual(Array(6).fill(200));
    later(10 * 60000);
    const statuses = await Promise.all([access_token, ...tokens].map(callHub));
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
  });

  it('replaces the last one at once when a person signs the agent in again', async () => {
    const agent = await connectAgent();
    const before = await signIn(agent);
    const after = await signIn(agent);
    expect(await callHub(before.access_token)).toBe(401);
    expect((await renew(agent.id, agent.secret, before.refresh_token)).status).toBe(400);
    expect(await callHub(after.access_token)).toBe(200);
  });
});

describe('what the Agents screen is told', () => {
  it('says when a sign-in ends and whether it renews, and nothing secret', async () => {
    const agent = await connectAgent();
    expect(await listed(agent.id)).toMatchObject({ signInEnds: null, renewsSignIn: false });
    await signIn(agent);
    const row = await listed(agent.id);
    expect(row).toMatchObject({ signInEnds: '2026-12-26T11:49:30.000Z', renewsSignIn: true });
    expect(Object.keys(row!).filter((key) => /hash|token|secret|revision/i.test(key))).toEqual([]);
  });

  it('says that a sign-in from before renewals existed ends, and stays ended', async () => {
    const agent = await connectAgent();
    await signIn(agent);
    // As stored by the code before 2026-12-27.
    const {
      refreshHash: _hash,
      replacedTokens: _old,
      revision: _r,
      ...stored
    } = (await connections.get(agent.id))!;
    await connections.put(agent.id, stored);
    expect(await listed(agent.id)).toMatchObject({
      signInEnds: '2026-12-26T11:49:30.000Z',
      renewsSignIn: false,
    });
    expect((await renew(agent.id, agent.secret, 'anything')).status).toBe(400);
    // Signing it in once more is all it needs.
    await signIn(agent);
    expect(await listed(agent.id)).toMatchObject({ renewsSignIn: true });
  });
});

it('does not put back a switch turned off while an agent signs in', async () => {
  const agent = await connectAgent();
  await admin(`/connections/${agent.id}`, 'PUT', { passwords: 'allowed' });
  const read = (await connections.get(agent.id))!;
  await patchConnection(agent.id, { passwords: 'never' });
  // The sign-in read the connection before that change, and saves after it.
  expect(await updateConnection(read, { tokenExpires: Date.now() + DAY })).toBeNull();
  expect((await connections.get(agent.id))?.passwords).toBe('never');
});

it('advertises what the token endpoint accepts', () => {
  const issuer = JSON.parse(
    readFileSync(new URL('../../../../../public/broker-issuer.json', import.meta.url), 'utf8'),
  );
  expect(issuer.grant_types_supported).toEqual(['authorization_code', 'refresh_token']);
  // Claude asks for a refresh token only when this is listed.
  expect(issuer.scopes_supported).toContain('offline_access');
});
