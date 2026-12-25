/** Run the locked account routers and serializers with an in-memory Stripe transport. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TEST_USER, request } from './helpers/contract-harness.ts';
import issuing from '../locked/issuing-routes.ts';
import treasury from '../locked/treasury-routes.ts';

const { audit, restrict } = vi.hoisted(() => ({ audit: vi.fn(), restrict: vi.fn() }));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: audit } }));
vi.mock('../request-context.ts', () => ({ noteRestrictedRequest: restrict }));
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireSuperAdmin: makeRoleGate(['super_admin'], 'DENIED') };
});
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../error.middleware.ts', () => ({ asyncHandler: <T>(handler: T) => handler }));

const transport = vi.fn();
let env: Record<string, string>;
beforeEach(() => {
  vi.resetAllMocks();
  env = {
    STRIPE_SECRET_KEY: 'fixture-only',
    STRIPE_FINANCIAL_ACCOUNT_ID: 'fa_fixture',
    STRIPE_CONNECTED_ACCOUNT_ID: 'acct_fixture',
  };
  vi.stubGlobal('Deno', { env: { get: (key: string) => env[key] } });
  vi.stubGlobal('fetch', transport);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function reply(data: unknown, status = 200) {
  transport.mockResolvedValueOnce(Response.json(data, { status }));
}
function lastRequest() {
  const [url, init] = transport.mock.lastCall!;
  return {
    url: new URL(url),
    headers: new Headers(init.headers),
    form: Object.fromEntries(new URLSearchParams(init.body)),
    method: init.method,
  };
}
function auditEntry(action: string, entityId: string, severity = 'warning') {
  expect(audit).toHaveBeenCalledTimes(1);
  const [entry] = audit.mock.calls[0];
  expect(entry).toMatchObject({
    actorId: DEFAULT_TEST_USER,
    actorRole: 'super_admin',
    restricted: true,
    severity,
    action,
    entityId,
  });
  return entry;
}
const post = (path: string, body: unknown) => request(issuing, path, { method: 'POST', body });

describe('locked account access', () => {
  it.each([
    ['POST', '/cards/card_fixture/secrets', issuing],
    ['GET', '/financial-account', treasury],
  ] as const)(
    'marks refused requests restricted before the guard on %s %s',
    async (method, path, app) => {
      expect((await request(app, path, { method, auth: false })).status).toBe(401);
      expect((await request(app, path, { method, as: 'admin' })).status).toBe(403);
      expect(restrict).toHaveBeenCalledTimes(2);
      expect(transport).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
    },
  );
});

const holder = { id: 'holder_fixture', name: 'Example', type: 'company', status: 'active' };
const billingAddress = { line1: ' A ', city: 'XY', postalCode: ' 01 ', country: ' us ' };
const card = {
  id: 'card_fixture',
  last4: '0000',
  exp_month: 10,
  exp_year: 2031,
  currency: 'usd',
  cardholder: holder.id,
};
const secrets = { number: 'fixture-number', cvc: 'fixture-code' };
const cardInput = { cardholderId: holder.id };
const virtual = {
  type: 'virtual',
  status: 'active',
  cardholder: holder.id,
  'expand[]': 'cardholder',
};

describe('cardholder records', () => {
  it('refuses incomplete identity or address fields before creating a record', async () => {
    for (const [body, field] of [
      [{}, 'name'],
      [{ name: 'Example' }, 'line1'],
      [{ name: 'Example', billingAddress: { ...billingAddress, country: ' ' } }, 'country'],
    ] as const) {
      const result = await post('/cardholders', body);
      expect(result.status).toBe(400);
      expect(await result.json()).toEqual({ error: expect.stringContaining(field) });
    }
    expect(transport).not.toHaveBeenCalled();
  });

  it('encodes the company and address, keeping contact and tax data out of the audit log', async () => {
    reply({ ...holder, phone_number: 'fixture-phone', email: 'test@example.com' });
    const res = await post('/cardholders', {
      name: ' Example ',
      email: ' test@example.com ',
      phoneNumber: ' fixture-phone ',
      taxId: ' fixture-tax ',
      billingAddress: { ...billingAddress, line2: ' Floor 2 ', state: ' CA ' },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      cardholder: { ...holder, phoneNumber: 'fixture-phone' },
    });
    const { form, method, url } = lastRequest();
    expect(url.pathname).toBe('/v1/issuing/cardholders');
    expect(method).toBe('POST');
    expect(form).toEqual({
      name: 'Example',
      type: 'company',
      status: 'active',
      email: 'test@example.com',
      phone_number: 'fixture-phone',
      'company[tax_id]': 'fixture-tax',
      'billing[address][line1]': 'A',
      'billing[address][line2]': 'Floor 2',
      'billing[address][city]': 'XY',
      'billing[address][state]': 'CA',
      'billing[address][postal_code]': '01',
      'billing[address][country]': 'US',
    });
    const entry = auditEntry('issuing_cardholder_created', holder.id);
    expect(entry.metadata).toEqual({ type: 'company' });
    expect(JSON.stringify(entry)).not.toMatch(/fixture-phone|fixture-tax|test@example/);
  });

  it('omits blank optional values for an individual and normalises missing contact details on list', async () => {
    const individual = { ...holder, type: 'individual' };
    reply(individual);
    const res = await post('/cardholders', { ...individual, email: ' ', billingAddress });
    expect(res.status).toBe(201);
    const { form } = lastRequest();
    expect(form.type).toBe('individual');
    expect(form).not.toHaveProperty('email');
    expect(Object.keys(form)).not.toContain('company[tax_id]');
    reply({ data: [individual] });
    const list = await request(issuing, '/cardholders');
    expect(await list.json()).toEqual({
      success: true,
      cardholders: [{ ...individual, email: null, phoneNumber: null }],
    });
  });
});

describe('virtual cards', () => {
  it.each([
    [{}, 'cardholderId'],
    [{ ...cardInput, spendingLimitInterval: 'daily' }, 'spendingLimitAmount'],
    [{ ...cardInput, spendingLimitAmount: 0 }, 'spendingLimitAmount'],
    [{ ...cardInput, spendingLimitAmount: 1.2 }, 'spendingLimitAmount'],
    [
      { ...cardInput, spendingLimitAmount: 1, spendingLimitInterval: 'hourly' },
      'spendingLimitInterval',
    ],
  ])('rejects invalid spending controls %j', async (body, field) => {
    const res = await post('/cards', body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringContaining(field) });
    expect(transport).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('scopes the virtual card and its spending limit to the connected financial account', async () => {
    reply({ ...card, currency: 'eur', cardholder: holder, ...secrets });
    const limit = { spendingLimitAmount: 600, spendingLimitInterval: 'monthly' };
    const res = await post('/cards', { ...cardInput, currency: 'eur', ...limit });
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data).toMatchObject({
      success: true,
      card: { ...cardInput, cardholderName: holder.name, expMonth: 10, expYear: 2031 },
    });
    expect(JSON.stringify(data)).not.toMatch(/fixture-number|fixture-code/);
    const { form, headers } = lastRequest();
    expect(headers.get('Stripe-Account')).toBe(env.STRIPE_CONNECTED_ACCOUNT_ID);
    expect(form).toEqual({
      ...virtual,
      currency: 'eur',
      financial_account: env.STRIPE_FINANCIAL_ACCOUNT_ID,
      'spending_controls[spending_limits][0][amount]': '600',
      'spending_controls[spending_limits][0][interval]': 'monthly',
    });
    const entry = auditEntry('issuing_card_created', card.id);
    expect(entry.metadata).toMatchObject({ ...limit, ...cardInput, last4: card.last4 });
  });

  it('uses platform funds in USD without a connected account or explicit limits', async () => {
    delete env.STRIPE_CONNECTED_ACCOUNT_ID;
    reply(card);
    const res = await post('/cards', cardInput);
    expect(res.status).toBe(201);
    const { form, headers } = lastRequest();
    expect(headers.has('Stripe-Account')).toBe(false);
    expect(form).toEqual({ ...virtual, currency: 'usd' });
    const entry = auditEntry('issuing_card_created', card.id);
    expect(entry.metadata).toEqual({ ...cardInput, last4: card.last4, currency: 'usd' });
  });

  it('lists cardholders by ID or expanded name without returning secret fields', async () => {
    const second = { ...card, id: 'second', cardholder: holder };
    reply({ data: [{ ...card, ...secrets }, second] });
    const result = await request(issuing, '/cards');
    const data = await result.json();
    expect(data.cards).toMatchObject([
      { ...cardInput, cardholderName: null },
      { ...cardInput, cardholderName: holder.name },
    ]);
    expect(JSON.stringify(data)).not.toMatch(/fixture-number|fixture-code/);
    expect(lastRequest().url.searchParams.getAll('expand[]')).toEqual(['data.cardholder']);
    expect(audit).not.toHaveBeenCalled();
  });

  it('audits the explicit reveal at critical severity without recording the revealed values', async () => {
    reply({ ...card, ...secrets });
    const res = await post('/cards/card_fixture/secrets', {});
    expect(await res.json()).toEqual({
      success: true,
      secrets: { ...secrets, last4: card.last4, expMonth: 10, expYear: 2031 },
    });
    expect(lastRequest().url.searchParams.getAll('expand[]')).toEqual(['number', 'cvc']);
    const entry = auditEntry('issuing_card_secrets_revealed', card.id, 'critical');
    expect(entry.metadata).toEqual({ last4: card.last4 });
    expect(JSON.stringify(entry)).not.toMatch(/fixture-number|fixture-code/);
  });

  it('refuses a partial reveal and never logs a successful reveal', async () => {
    reply({ ...card, number: secrets.number });
    const res = await post('/cards/card_fixture/secrets', {});
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringContaining('unavailable') });
    expect(audit).not.toHaveBeenCalled();
  });

  it('distinguishes account configuration from upstream service errors', async () => {
    delete env.STRIPE_CONNECTED_ACCOUNT_ID;
    reply({ error: { message: 'You can only issue cards for your connected accounts' } }, 403);
    const denied = await post('/cards', cardInput);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({
      error: expect.stringContaining('STRIPE_CONNECTED_ACCOUNT_ID'),
    });
    transport.mockResolvedValueOnce(new Response('offline', { status: 503 }));
    expect((await request(issuing, '/cards')).status).toBe(502);
    delete env.STRIPE_SECRET_KEY;
    expect((await request(issuing, '/cardholders')).status).toBe(500);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(audit).not.toHaveBeenCalled();
  });
});

describe('Treasury records', () => {
  it('reveals bank details only in the response and restricts the audit to counts', async () => {
    reply({ id: 'fa_fixture', status: 'open' });
    reply({ company: { name: 'Example' } });
    const bank = { account_number: 'fixture-bank', routing_number: 'fixture-routing' };
    const credentials = { type: 'us_bank_account', us_bank_account: bank };
    reply({ data: [{ credentials }, { id: 'pending' }] });
    const result = await request(treasury, '/financial-account');
    expect(await result.json()).toMatchObject({
      account: {
        accountHolderName: 'Example',
        bankDetails: [{ accountNumber: 'fixture-bank' }, { accountNumber: null }],
      },
    });
    const entry = auditEntry('treasury_bank_details_viewed', 'fa_fixture');
    expect(entry.metadata).toEqual({ status: 'open', bankDetailsCount: 2, revealedNumberCount: 1 });
    expect(JSON.stringify(entry)).not.toMatch(/fixture-bank|fixture-routing/);
  });

  it('uses platform-scoped requests and preserves minor units across balances', async () => {
    env.STRIPE_MM_API_VERSION = 'fixture-version';
    reply({
      storage: { holds_currencies: ['gbp'] },
      balance: { available: { gbp: { value: 105 } }, outbound_pending: { eur: { value: 12 } } },
    });
    const result = await request(treasury, '/balance');
    const { balance } = await result.json();
    expect(balance).toMatchObject({ currency: 'gbp', cash: 105 });
    expect(balance.perCurrency).toMatchObject([
      { currency: 'eur', outboundPending: 12 },
      { currency: 'gbp', cash: 105 },
    ]);
    expect(lastRequest().headers.get('Stripe-Version')).toBe('fixture-version');
    expect(lastRequest().headers.has('Stripe-Account')).toBe(false);
    reply({ available: [{ amount: 31, currency: 'eur', source_types: { card: 31 } }] });
    const platform = await request(treasury, '/platform-balance');
    expect(await platform.json()).toEqual({
      success: true,
      balance: { available: [{ amount: 31, currency: 'eur' }], pending: [] },
    });
    expect(lastRequest().url.pathname).toBe('/v1/balance');
    expect(lastRequest().headers.has('Stripe-Account')).toBe(false);
  });

  it.each([
    ['?limit=0', '1'],
    ['?limit=101', '100'],
    ['?limit=bad', '25'],
    ['', '25'],
  ])('bounds transaction requests %s and maps missing details', async (query, limit) => {
    const payment = {
      id: 'payment',
      amount: { value: -712, currency: 'gbp' },
      flow: { type: 'outgoing' },
      created: '2026-01-01T00:00:00Z',
      status: 'posted',
      description: 'Invoice',
    };
    reply({ data: [payment, { id: 'pending', category: 'transfer' }, { id: 'unknown' }] });
    const result = await request(treasury, '/transactions' + query);
    const { url } = lastRequest();
    expect(url.searchParams.get('financial_account')).toBe('fa_fixture');
    expect(url.searchParams.get('limit')).toBe(limit);
    const [paid, pending, unknown] = (await result.json()).transactions;
    expect(paid).toMatchObject({
      amount: -712,
      currency: 'gbp',
      flowType: 'outgoing',
      created: 1767225600,
    });
    expect(pending.flowType).toBe('transfer');
    expect(unknown).toMatchObject({ amount: 0, flowType: null, created: 0, status: 'unknown' });
  });

  it('propagates client errors and converts upstream outages to gateway failures', async () => {
    reply({ message: 'Account missing' }, 404);
    const res = await request(treasury, '/financial-account');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Account missing' });
    reply({ error: { message: 'Unavailable' } }, 503);
    expect((await request(treasury, '/platform-balance')).status).toBe(502);
    delete env.STRIPE_FINANCIAL_ACCOUNT_ID;
    expect((await request(treasury, '/transactions')).status).toBe(500);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(audit).not.toHaveBeenCalled();
  });

  it.each([
    ['/send', 'destinationPaymentMethod'],
    ['/deposit', 'originPaymentMethod'],
  ])('validates %s and leaves transfers disabled even for valid requests', async (path, field) => {
    const send = async (body: unknown, reason: string) => {
      const result = await request(treasury, path, { method: 'POST', body });
      expect(result.status).toBe(400);
      expect(await result.json()).toEqual({ error: expect.stringContaining(reason) });
    };
    for (const amount of ['1', 1.5, 0]) await send({ amount }, 'positive integer');
    await send({ amount: 10_000_001 }, 'maximum');
    await send({ amount: 1, [field]: ' ' }, field);
    const input = { amount: 10_000_000, [field]: ' pm_test ' };
    await send(input, 'idempotencyKey');
    const valid = {
      ...input,
      idempotencyKey: 'key',
      customer: 'x',
      currency: 'eur',
      description: 'test',
    };
    await send(valid, 'not yet available');
    expect(transport).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});
