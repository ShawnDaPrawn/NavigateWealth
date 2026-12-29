/**
 * GET /clients/:clientId/envelopes: a client sees the documents sent to them,
 * found by their own address only, as their own pages show them; staff see
 * their firm's envelopes without any signer's secrets.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/esign-client-envelopes.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Caller {
  id: string;
  email: string;
  role: string;
  app_metadata?: { firm_id: string };
}
const caller = vi.hoisted(() => ({
  current: { id: 'client-1', email: 'Thandi@Example.com', role: 'client' } as Caller,
}));
const getClientEnvelopes = vi.hoisted(() => vi.fn());
const getUserById = vi.hoisted(() => vi.fn());

vi.mock('../stderr-logger.ts', () => ({
  createModuleLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));
vi.mock('../auth-mw.ts', () => ({
  getAuthContext: async () => ({
    user: {
      id: caller.current.id,
      email: caller.current.email,
      app_metadata: caller.current.app_metadata,
    },
    userId: caller.current.id,
    role: caller.current.role,
    token: 't',
  }),
}));
vi.mock('../client-access.ts', () => ({
  canAccessClientAs: async (who: { id: string; role: string }, clientId: string) =>
    who.id === clientId || who.role !== 'client',
}));
vi.mock('../kv_store.tsx', () => ({ get: async () => null }));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ auth: { admin: { getUserById } } }),
}));
vi.mock('../esign-services.ts', () => ({ getClientEnvelopes }));
vi.mock('../esign-auth-error-response.ts', () => ({
  authErrorResponse: (_e: unknown, message: string) =>
    new Response(JSON.stringify({ error: message }), { status: 500 }),
}));

import app from '../esign-sender-envelope-routes';
import {
  concernsClient,
  envelopeForClient,
  envelopeForViewer,
} from '../esign-client-envelope-view';

const FIRM = { firm_id: 'navigate' };
const ADMIN: Caller = {
  id: 'admin-1',
  email: 'admin@example.com',
  role: 'admin',
  app_metadata: FIRM,
};

const signer = (id: string, email: string, extra: Record<string, unknown> = {}) => ({
  id,
  envelope_id: 'env-1',
  name: id,
  email,
  phone: '+27820000000',
  role: 'Client',
  order: 1,
  status: 'sent',
  signature_data: 'data:image/png;base64,AAAA',
  ip_address: '203.0.113.9',
  access_token: `token-${id}`,
  access_code: '1234',
  otp_hash: 'hash',
  otp_expires_at: '2026-12-17T00:00:00Z',
  otp_required: true,
  ...extra,
});

const ENVELOPE = {
  id: 'env-1',
  firm_id: 'navigate',
  client_id: 'client-1',
  title: 'Record of advice',
  status: 'partially_signed',
  signing_mode: 'parallel',
  created_at: '2026-12-01T08:00:00Z',
  sent_at: '2026-12-03T08:00:00Z',
  expires_at: '2099-01-01T00:00:00Z',
  signed_document_path: 'signed/env-1.pdf',
  draft_signers: [{ name: 'Sipho', email: 'sipho@example.com', access_code: '1234' }],
  document: { storage_path: 'documents/env-1.pdf' },
  fields: [{ id: 'f1', signer_id: 's-spouse', value: 'his answer' }],
  audit_events: [{ action: 'signed', ip: '203.0.113.9' }],
  signers: [signer('s-client', 'thandi@example.com'), signer('s-spouse', 'sipho@example.com')],
};

const ADVISER: Caller = { id: 'adviser-1', email: 'adviser@example.com', role: 'adviser' };

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  getUserById.mockReset().mockResolvedValue({ data: { user: { email: 'thandi@example.com' } } });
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

  // The address on their file is where their mail goes, which can be a parent's.
  it.each([ADMIN, ADVISER])(
    'looks it up by the address the client signs in with, for staff too ($role)',
    async (staff) => {
      caller.current = staff;
      await list('?email=someone-else@example.com');
      expect(getUserById).toHaveBeenCalledExactlyOnceWith('client-1');
      expect(getClientEnvelopes).toHaveBeenLastCalledWith('client-1', 'thandi@example.com');
    },
  );

  it('goes by the client alone when they have no account, and says when it cannot be read', async () => {
    caller.current = ADMIN;
    getUserById.mockResolvedValue({ data: { user: null }, error: { status: 404 } });
    expect((await list()).status).toBe(200);
    expect(getClientEnvelopes).toHaveBeenLastCalledWith('client-1', undefined);

    getClientEnvelopes.mockClear();
    getUserById.mockResolvedValue({ data: { user: null }, error: { status: 503 } });
    expect((await list()).status).toBe(500);
    expect(getClientEnvelopes).not.toHaveBeenCalled();
  });

  it('gives a client the documents sent to them, though they belong to no firm', async () => {
    const { status, body } = await list();
    expect(status).toBe(200);
    expect(body.envelopes.map((e) => e.id)).toEqual(['env-1']);
  });

  it("sends a client what their own pages show, and nothing of the practice's or a co-signer's", async () => {
    const { body } = await list();
    expect(body.envelopes[0]).toEqual({
      id: 'env-1',
      client_id: 'client-1',
      title: 'Record of advice',
      status: 'partially_signed',
      signing_mode: 'parallel',
      created_at: '2026-12-01T08:00:00Z',
      sent_at: '2026-12-03T08:00:00Z',
      expires_at: '2099-01-01T00:00:00Z',
      signers: [
        {
          id: 's-client',
          name: 's-client',
          email: 'thandi@example.com',
          role: 'Client',
          order: 1,
          status: 'sent',
          access_token: 'token-s-client',
        },
        { id: 's-spouse', name: 's-spouse', role: 'Client', order: 1, status: 'sent' },
      ],
    });
  });

  it('leaves out drafts and documents about the client that somebody else signs', async () => {
    getClientEnvelopes.mockResolvedValue([
      { ...ENVELOPE, id: 'draft', status: 'draft' },
      { ...ENVELOPE, id: 'theirs', signers: [signer('s-spouse', 'sipho@example.com')] },
      ENVELOPE,
    ]);
    expect((await list()).body.envelopes.map((e) => e.id)).toEqual(['env-1']);
  });

  it("gives staff their own firm's envelopes only, drafts included, and no signer's secrets", async () => {
    caller.current = ADMIN;
    getClientEnvelopes.mockResolvedValue([
      ENVELOPE,
      { ...ENVELOPE, id: 'draft', status: 'draft' },
      { ...ENVELOPE, id: 'other-firm', firm_id: 'somebody-else' },
    ]);
    const { envelopes } = (await list()).body;
    expect(envelopes.map((e) => e.id)).toEqual(['env-1', 'draft']);
    for (const s of envelopes[0].signers) {
      for (const secret of ['access_token', 'access_code', 'otp_hash', 'otp_expires_at']) {
        expect(s).not.toHaveProperty(secret);
      }
    }
  });
});

describe("a client's own signing token", () => {
  const me = { id: 'client-1', email: 'thandi@example.com' };
  const tokenFor = (envelope: Record<string, unknown>) =>
    (envelopeForClient({ ...ENVELOPE, ...envelope }, me)?.signers as Record<string, unknown>[]).map(
      (s) => s.access_token,
    );
  const mine = (extra = {}) => signer('mine', 'thandi@example.com', { order: 2, ...extra });
  const first = (status: string) => signer('first', 'sipho@example.com', { order: 1, status });
  const inTurn = { signing_mode: 'sequential' };

  it('comes along while it is their turn, and not before', () => {
    expect(tokenFor({ ...inTurn, signers: [first('sent'), mine({ status: 'pending' })] })).toEqual([
      undefined,
      undefined,
    ]);
    expect(tokenFor({ ...inTurn, signers: [first('signed'), mine()] })).toEqual([
      undefined,
      'token-mine',
    ]);
  });

  it.each([
    ['they have signed', { signers: [mine({ status: 'signed' }), first('sent')] }],
    ['the last day to sign has passed', { signers: [mine()], expires_at: '2020-01-01T00:00:00Z' }],
    ['the document was recalled', { signers: [mine()], status: 'voided' }],
    ['they only receive a copy', { signers: [mine({ kind: 'cc' }), first('sent')] }],
  ])('stays behind when %s', (_why, envelope) => {
    expect(tokenFor(envelope).filter(Boolean)).toEqual([]);
  });

  it('comes along again once everyone has signed, for the signed copy', () => {
    const signers = [first('signed'), mine({ status: 'signed' })];
    expect(tokenFor({ signers, status: 'completed' })).toEqual([undefined, 'token-mine']);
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

  it('keeps what was sent to a child from the parent whose mailbox they share', () => {
    const parent = { id: 'parent', email: 'family@example.com' };
    const child = { id: 'child', email: 'family+child@example.com' };
    const sentTo = (extra: object) => ({
      ...ENVELOPE,
      client_id: 'somebody-else',
      signers: [signer('s', 'family@example.com', extra)],
    });

    const toTheChild = sentTo({ client_id: 'child' });
    expect([child, parent].map((who) => concernsClient(toTheChild, who))).toEqual([true, false]);
    expect(envelopeForClient(toTheChild, parent)).toBeNull();
    expect(envelopeForClient(toTheChild, child)).toMatchObject({
      signers: [{ access_token: 'token-s' }],
    });

    // Typed in, it is whoever signs in with that address.
    const typedIn = sentTo({ client_id: undefined });
    expect([child, parent].map((who) => concernsClient(typedIn, who))).toEqual([false, true]);
  });
});
