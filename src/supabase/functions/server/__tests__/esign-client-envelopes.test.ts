/**
 * GET /clients/:clientId/envelopes: a client sees envelopes for their own
 * address only, and no signer's secrets but their own signing token.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/esign-client-envelopes.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const caller = vi.hoisted(() => ({
  current: { id: 'client-1', email: 'Thandi@Example.com', role: 'client' },
}));
const getClientEnvelopes = vi.hoisted(() => vi.fn());
const profile = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));

vi.mock('../stderr-logger.ts', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));
vi.mock('../auth-mw.ts', () => ({
  getAuthContext: async () => ({
    user: { id: caller.current.id, email: caller.current.email },
    userId: caller.current.id,
    role: caller.current.role,
    token: 't',
  }),
}));
vi.mock('../client-access.ts', () => ({
  canAccessClientAs: async (who: { id: string; role: string }, clientId: string) =>
    who.id === clientId || who.role !== 'client',
  isPlatformAdminRole: (role: string) => role === 'admin',
}));
vi.mock('../kv_store.tsx', () => ({
  get: async (key: string) =>
    key === 'user_profile:client-1:personal_info' ? profile.current : null,
}));
vi.mock('../esign-services.ts', () => ({ getClientEnvelopes }));
vi.mock('../esign-firm-scope.ts', () => ({ belongsToFirm: () => true }));
vi.mock('../esign-auth-error-response.ts', () => ({
  authErrorResponse: (_e: unknown, message: string) =>
    new Response(JSON.stringify({ error: message }), { status: 500 }),
}));

import app from '../esign-sender-envelope-routes';
import { envelopeForViewer, envelopeLookupEmail } from '../esign-client-envelope-view';

const signer = (id: string, email: string, extra: Record<string, unknown> = {}) => ({
  id,
  envelope_id: 'env-1',
  name: id,
  email,
  order: 1,
  status: 'sent',
  access_token: `token-${id}`,
  access_code: '1234',
  otp_hash: 'hash',
  otp_expires_at: '2026-12-17T00:00:00Z',
  otp_required: true,
  ...extra,
});

const ENVELOPE = {
  id: 'env-1',
  title: 'Record of advice',
  status: 'partially_signed',
  signers: [signer('s-client', 'thandi@example.com'), signer('s-spouse', 'sipho@example.com')],
};

beforeEach(() => {
  caller.current = { id: 'client-1', email: 'Thandi@Example.com', role: 'client' };
  getClientEnvelopes.mockReset().mockResolvedValue([structuredClone(ENVELOPE)]);
});

async function list(query = '') {
  const res = await app.request(`/clients/client-1/envelopes${query}`);
  return { status: res.status, body: (await res.json()) as { envelopes: (typeof ENVELOPE)[] } };
}

describe('GET /clients/:clientId/envelopes', () => {
  it("looks a client's envelopes up by their own address, whatever email the query names", async () => {
    await list('?email=someone-else@example.com');
    expect(getClientEnvelopes).toHaveBeenCalledWith('client-1', 'Thandi@Example.com');
  });

  it('still lets staff name the address to look up', async () => {
    caller.current = { id: 'admin-1', email: 'admin@example.com', role: 'admin' };
    await list('?email=thandi@example.com');
    expect(getClientEnvelopes).toHaveBeenCalledWith('client-1', 'thandi@example.com');
  });

  it("gives an adviser their own client's envelopes, whatever address the request names", async () => {
    caller.current = { id: 'adviser-1', email: 'adviser@example.com', role: 'adviser' };
    profile.current = { email: 'thandi@example.com' };
    await list('?email=someone-else@example.com');
    expect(getClientEnvelopes).toHaveBeenLastCalledWith('client-1', 'thandi@example.com');

    profile.current = { personalInformation: { email: 'older@example.com' } };
    await list('?email=someone-else@example.com');
    expect(getClientEnvelopes).toHaveBeenLastCalledWith('client-1', 'older@example.com');

    profile.current = null;
    await list('?email=someone-else@example.com');
    expect(getClientEnvelopes).toHaveBeenLastCalledWith('client-1', undefined);
  });

  it("returns no signer's code or OTP, and only the client's own signing token", async () => {
    const { status, body } = await list();
    expect(status).toBe(200);
    const [mine, theirs] = body.envelopes[0].signers;
    expect(mine.access_token).toBe('token-s-client');
    expect(theirs).not.toHaveProperty('access_token');
    for (const s of [mine, theirs]) {
      expect(s).not.toHaveProperty('access_code');
      expect(s).not.toHaveProperty('otp_hash');
      expect(s).not.toHaveProperty('otp_expires_at');
    }
  });

  it('gives staff no signing token at all', async () => {
    caller.current = { id: 'admin-1', email: 'admin@example.com', role: 'admin' };
    const { body } = await list();
    expect(body.envelopes[0].signers.every((s) => !('access_token' in s))).toBe(true);
  });
});

describe('the view rules', () => {
  it('matches a signer to the viewer by client id or by address, in any case', () => {
    const env = { ...ENVELOPE, signers: [signer('a', 'x@example.com', { client_id: 'client-1' })] };
    expect(envelopeForViewer(env, { id: 'client-1' }).signers?.[0]).toHaveProperty('access_token');
    expect(
      envelopeForViewer(ENVELOPE, { id: 'nobody', email: 'SIPHO@example.com' }).signers?.[1],
    ).toHaveProperty('access_token');
  });

  it("uses the query's address only for someone other than the client", () => {
    expect(envelopeLookupEmail({ id: 'c', email: 'c@x.co' }, 'c', 'other@x.co')).toBe('c@x.co');
    expect(envelopeLookupEmail({ id: 'c' }, 'c', 'other@x.co')).toBeUndefined();
    expect(envelopeLookupEmail({ id: 'admin' }, 'c', 'c@x.co')).toBe('c@x.co');
  });
});
