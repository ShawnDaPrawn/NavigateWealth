/**
 * form-requests-routes.ts — a form sent to a client to fill in from a link.
 *
 * Pinned here:
 *   1. Only an admin makes a link, only for a form in use that asks
 *      something, and the link carries a copy of the form as saved.
 *   2. The public read gives the form's questions and the recipient's name,
 *      never the answers, the client's id or email; a closed link says so.
 *   3. The public submit stores once, only answers to the form's questions,
 *      and refuses a closed link, a second submission, a flood from one IP,
 *      an oversized body and an answer the form cannot hold.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

type Row = Record<string, unknown> & { id: string; status: string; expires_at: string };

const store = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(),
  forms: new Map<string, Record<string, unknown>>(),
  clients: new Set<string>(),
  submitRace: false,
}));
const audit = vi.hoisted(() => ({ record: vi.fn(async () => ({})) }));
const limit = vi.hoisted(() => ({ allowed: true }));

vi.mock('../repositories/form-requests-repository.ts', () => ({
  getForm: vi.fn(async (id: string) => store.forms.get(id) ?? null),
  insertFormRequest: vi.fn(async (row: Record<string, unknown>) => {
    const saved = {
      ...row,
      id: '7d1f2a4e-0b3c-4d5e-8f60-123456789abc',
      status: 'sent',
      answers: null,
      created_at: new Date().toISOString(),
      submitted_at: null,
    };
    store.rows.set(saved.id, saved);
    return saved;
  }),
  findFormRequest: vi.fn(async (id: string) => store.rows.get(id) ?? null),
  submitFormRequest: vi.fn(async (id: string, answers: Record<string, unknown>, at: string) => {
    const row = store.rows.get(id) as Row | undefined;
    if (store.submitRace && row) {
      store.rows.set(id, { ...row, status: 'submitted', answers: {}, submitted_at: at });
      return false;
    }
    if (!row || row.status !== 'sent' || Date.parse(row.expires_at) <= Date.parse(at)) return false;
    store.rows.set(id, { ...row, status: 'submitted', answers, submitted_at: at });
    return true;
  }),
}));
vi.mock('../repositories/client-adviser-repository.ts', () => ({
  clientProfileId: (id: string) => `${id}:personal_info`,
  clientProfiles: {
    get: vi.fn(async (key: string) =>
      store.clients.has(key.replace(':personal_info', '')) ? { firstName: 'T' } : null,
    ),
  },
}));
vi.mock('../public-form-rate-limit.ts', () => ({
  FORM_REQUEST_IP_LIMIT_PER_HOUR: 30,
  checkIpOnlyRateLimit: vi.fn(async () => ({ allowed: limit.allowed })),
}));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: audit }));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super_admin'],
    'FORBIDDEN_ADMIN',
  ),
}));

import app, { LINK_DAYS, MAX_SUBMISSION_BYTES } from '../form-requests-routes.ts';
import { checkIpOnlyRateLimit } from '../public-form-rate-limit.ts';

const ID = '7d1f2a4e-0b3c-4d5e-8f60-123456789abc';
const CLIENT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const BLOCKS = [
  { id: 'h', type: 'section_header', data: { title: 'Details' } },
  { id: 'g', type: 'field_grid', data: { fields: [{ key: 'fullName', label: 'Name' }] } },
  { id: 'q', type: 'compliance_question', data: { question: 'Replacing a policy?' } },
];

const admin = { Authorization: 'Bearer t', 'Content-Type': 'application/json' };

function make(body: unknown, headers: Record<string, string> = admin) {
  return app.request('/', { method: 'POST', headers, body: JSON.stringify(body) });
}

function submit(body: unknown, id = ID) {
  return app.request(`/${id}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function seed(over: Record<string, unknown> = {}) {
  store.rows.set(ID, {
    id: ID,
    resource_id: 'form-1',
    form_name: 'Client Consent Form',
    blocks: BLOCKS,
    client_id: CLIENT,
    recipient_name: 'Thandi Mokoena',
    recipient_email: 'thandi@example.com',
    status: 'sent',
    answers: null,
    created_by: 'admin-1',
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    submitted_at: null,
    ...over,
  });
}

beforeEach(() => {
  store.rows.clear();
  store.forms.clear();
  store.clients.clear();
  store.submitRace = false;
  limit.allowed = true;
  vi.clearAllMocks();
  store.forms.set('form-1', {
    id: 'form-1',
    title: 'Client Consent Form',
    category: 'Forms',
    status: 'published',
    blocks: BLOCKS,
  });
  store.clients.add(CLIENT);
});

describe('POST /form-requests (make a link)', () => {
  it('is for admins only', async () => {
    expect((await make({}, { 'Content-Type': 'application/json' })).status).toBe(401);
    expect((await make({}, { ...admin, 'x-test-role': 'client' })).status).toBe(403);
  });

  it('rejects malformed JSON before saving or auditing a request', async () => {
    const response = await app.request('/', { method: 'POST', headers: admin, body: '{' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'Validation failed' });
    expect(store.rows.size).toBe(0);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('keeps a saved request usable when the audit service is unavailable', async () => {
    audit.record.mockRejectedValueOnce(new Error('audit unavailable'));
    const response = await make({ resourceId: 'form-1', recipientName: 'Kim' });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ request: { id: ID } });
    expect(store.rows.get(ID)).toMatchObject({ recipient_name: 'Kim', status: 'sent' });
    expect(audit.record).toHaveBeenCalledOnce();
  });

  it('copies the form as saved, for a client, closing after the set days', async () => {
    const before = Date.now();
    const res = await make({
      resourceId: 'form-1',
      clientId: CLIENT,
      recipientName: '  Thandi Mokoena ',
      recipientEmail: 'thandi@example.com',
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.request.id).toBe(ID);
    const row = store.rows.get(ID)!;
    expect(row).toMatchObject({
      resource_id: 'form-1',
      form_name: 'Client Consent Form',
      blocks: BLOCKS,
      client_id: CLIENT,
      recipient_name: 'Thandi Mokoena',
      recipient_email: 'thandi@example.com',
      created_by: 'test-user',
    });
    const days = (Date.parse(String(row.expires_at)) - before) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(LINK_DAYS - 0.01);
    expect(days).toBeLessThan(LINK_DAYS + 0.01);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'form_request_sent',
        entityId: ID,
        category: 'communication',
      }),
    );
    // The audit trail names the form, not the person.
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('Thandi');
  });

  it('makes a link for someone named who is not a client', async () => {
    const res = await make({ resourceId: 'form-1', recipientName: 'Sipho Dlamini' });
    expect(res.status).toBe(201);
    expect(store.rows.get(ID)).toMatchObject({ client_id: null, recipient_email: null });
  });

  it('refuses a missing name, an unknown form, a letter, an archived form and one that asks nothing', async () => {
    expect((await make({ resourceId: 'form-1', recipientName: ' ' })).status).toBe(400);
    expect(
      (await make({ resourceId: 'form-1', recipientName: 'A', recipientEmail: 'nope' })).status,
    ).toBe(400);
    expect((await make({ resourceId: 'nope', recipientName: 'A' })).status).toBe(404);
    store.forms.set('letter', { id: 'letter', category: 'Letters', blocks: BLOCKS });
    expect((await make({ resourceId: 'letter', recipientName: 'A' })).status).toBe(409);
    store.forms.set('old', { id: 'old', category: 'Forms', status: 'archived', blocks: BLOCKS });
    expect((await make({ resourceId: 'old', recipientName: 'A' })).status).toBe(409);
    store.forms.set('info', { id: 'info', category: 'Forms', blocks: [BLOCKS[0]] });
    expect((await make({ resourceId: 'info', recipientName: 'A' })).status).toBe(409);
    expect(store.rows.size).toBe(0);
  });

  it('refuses a client who does not exist', async () => {
    const res = await make({
      resourceId: 'form-1',
      clientId: '11111111-2222-4333-8444-555555555555',
      recipientName: 'A',
    });
    expect(res.status).toBe(404);
    expect(store.rows.size).toBe(0);
  });
});

describe('GET /form-requests/:id (public)', () => {
  it('gives an open link’s questions and the recipient’s name, and nothing private', async () => {
    seed();
    const res = await app.request(`/${ID}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const { request } = await res.json();
    expect(request).toEqual({
      id: ID,
      formName: 'Client Consent Form',
      recipientName: 'Thandi Mokoena',
      status: 'sent',
      expiresAt: expect.any(String),
      blocks: BLOCKS,
    });
  });

  it('says a submitted form was sent, without its questions or answers', async () => {
    seed({
      status: 'submitted',
      answers: { fullName: 'T' },
      submitted_at: new Date().toISOString(),
    });
    const { request } = await (await app.request(`/${ID}`)).json();
    expect(request.status).toBe('submitted');
    expect(request.blocks).toBeUndefined();
    expect(JSON.stringify(request)).not.toContain('fullName');
  });

  it('answers 410 for an expired or withdrawn link and 404 for an unknown one', async () => {
    seed({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect((await app.request(`/${ID}`)).status).toBe(410);
    seed({ status: 'cancelled' });
    expect((await app.request(`/${ID}`)).status).toBe(410);
    expect((await app.request('/00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});

describe('POST /form-requests/:id/submit (public)', () => {
  it('leaves the link open for a missing nested field and discards answers to hidden questions', async () => {
    const blocks = [
      { id: 'q', type: 'radio_options', data: { key: 'married' } },
      {
        id: 'family',
        type: 'container',
        data: {
          conditionVariable: 'married',
          conditionValue: 'Yes',
          blocks: [
            { id: 's', type: 'field_grid', data: { fields: [{ key: 'spouse', required: true }] } },
          ],
        },
      },
      {
        id: 'followup',
        type: 'field_grid',
        data: { fields: [{ key: 'extra', required: true }] },
        visibilityRule: { conditions: [{ fieldKey: 'spouse', operator: 'not_empty' }] },
      },
    ];
    seed({ blocks });
    for (const spouse of [undefined, '   ', []]) {
      expect((await submit({ responses: { married: 'Yes', spouse } })).status).toBe(400);
      expect(store.rows.get(ID)?.status).toBe('sent');
    }
    expect(
      (await submit({ responses: { married: 'No', spouse: 'Sam', extra: 'hidden' } })).status,
    ).toBe(200);
    expect(store.rows.get(ID)?.answers).toEqual({ married: 'No' });
  });

  it('stores only answers to the form’s questions, once', async () => {
    seed();
    const res = await submit({
      responses: { fullName: 'Thandi Mokoena', comp_q: 'No', role: 'admin', field_x_0: 'y' },
    });
    expect(res.status).toBe(200);
    expect(store.rows.get(ID)).toMatchObject({
      status: 'submitted',
      answers: { fullName: 'Thandi Mokoena', comp_q: 'No' },
    });
    const again = await submit({ responses: { fullName: 'Someone else' } });
    expect(again.status).toBe(409);
    expect((await again.json()).code).toBe('ALREADY_SUBMITTED');
    expect(store.rows.get(ID)!.answers).toEqual({ fullName: 'Thandi Mokoena', comp_q: 'No' });
  });

  it('refuses an expired or withdrawn link, and an unknown one', async () => {
    seed({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect((await submit({ responses: { fullName: 'T' } })).status).toBe(410);
    seed({ status: 'cancelled' });
    expect((await submit({ responses: { fullName: 'T' } })).status).toBe(410);
    expect((await submit({ responses: {} }, 'not-an-id')).status).toBe(404);
  });

  it('refuses an answer the form cannot hold, and unreadable or oversized bodies', async () => {
    seed();
    expect((await submit({ responses: { fullName: { a: 1 } } })).status).toBe(400);
    expect((await submit({ responses: 'text' })).status).toBe(400);
    expect((await submit('{not json')).status).toBe(400);
    const huge = JSON.stringify({ responses: { fullName: 'x'.repeat(MAX_SUBMISSION_BYTES) } });
    expect((await submit(huge)).status).toBe(413);
    expect(store.rows.get(ID)!.status).toBe('sent');
  });

  it('limits submissions per IP before reading anything', async () => {
    seed();
    limit.allowed = false;
    expect((await submit({ responses: { fullName: 'T' } })).status).toBe(429);
    expect(store.rows.get(ID)!.status).toBe('sent');
    expect(checkIpOnlyRateLimit).toHaveBeenCalledWith('form-request', expect.any(Function), 30);
  });

  it('answers 409 when another tab submitted between the read and the write', async () => {
    seed();
    store.submitRace = true;
    const res = await submit({ responses: { fullName: 'T' } });
    expect(res.status).toBe(409);
  });
});
