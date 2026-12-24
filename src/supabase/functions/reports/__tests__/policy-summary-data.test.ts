// @vitest-environment node
// Exercise the repositories behind the reports function. The Supabase client
// builds real requests, but this transport cannot reach a remote project.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from '../../server/__tests__/helpers/contract-harness.ts';
import { readPolicySummaryInput } from '../policy-summary-data.ts';
import { storePolicySummary } from '../policy-summary-store.ts';

const transport = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock('../../server/kv_store.tsx', async () =>
  (await import('../../server/__tests__/helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../../server/supabase-sdk.ts', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  return {
    createClient: (url: string, key: string) =>
      createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: transport },
      }),
  };
});

const asAt = '2026-12-15';
const profileKey = 'user_profile:a:personal_info';
const service = 'https://reports.example.invalid';

beforeEach(() => {
  kvStore.clear();
  transport.mockReset();
  const env: Record<string, string> = { SUPABASE_URL: service, SUPABASE_SERVICE_ROLE_KEY: 'test' };
  vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] } });
});
afterEach(() => vi.unstubAllGlobals());

it('returns no report for an unknown client without asking the will builder for data', async () => {
  await expect(readPolicySummaryInput('missing', asAt)).resolves.toBeNull();
  expect(transport).not.toHaveBeenCalled();
});

it('uses one client’s contact address, adviser, published analyses and wills', async () => {
  kvStore.set(profileKey, {
    firstName: 'Kim',
    lastName: 'Client',
    clientNumber: 'example-1',
    sharedEmail: { contactEmail: 'home@example.invalid' },
    email: 'home+kim@example.invalid',
    adviserId: 'assigned',
  });
  kvStore.set('personnel:profile:assigned', { firstName: 'Sam', lastName: ' Adviser ' });
  const policy = { id: 'income', categoryId: 'risk_planning', data: { cover: 5000 } };
  kvStore.set('policies:client:a', { policies: [policy] });
  kvStore.set('policies:client:ab', { policies: [{ id: 'other' }] });
  const fields = [{ id: 'cover', name: 'Income' }];
  kvStore.set('config:schema:risk_planning', { fields });
  kvStore.set('risk_planning_fna:a:latest', {
    status: 'published',
    finalNeeds: [{ riskType: 'income', grossNeed: '6000' }, {}],
    publishedAt: asAt,
  });
  const goals = {
    status: 'published',
    inputs: { goals: [{ id: 'one', goalName: 'House', linkedInvestmentIds: ['fund'] }] },
    results: { goalResults: [{ goalId: 'one', goalStatus: 'on-track' }] },
  };
  kvStore.set('investment-ina:client:a:v1', { ...goals, version: 1 });
  kvStore.set('investment-ina:client:a:v2', { ...goals, version: 2, status: 'draft', inputs: {} });
  kvStore.set('investment-ina:client:ab:v9', { ...goals, version: 9, inputs: {} });
  kvStore.set('will:a:living_will:first', { status: 'signed', signedAt: '2026-02-03', version: 1 });
  kvStore.set('will:ab:living_will:later', { status: 'draft', version: 2 });
  transport.mockResolvedValueOnce(Response.json([{ status: 'issued', issued_at: asAt }]));

  const report = await readPolicySummaryInput('a', asAt);
  expect(report).toMatchObject({
    asAt,
    client: {
      name: 'Kim Client',
      email: 'home@example.invalid',
      clientNumber: 'example-1',
      adviserName: 'Sam Adviser',
    },
    policies: [policy],
    fieldsByCategory: { risk_planning: fields },
    riskNeeds: { publishedAt: asAt, needs: [{ riskType: 'income', grossNeed: 6000 }] },
    goalLinks: { fund: { name: 'House', status: 'On track' } },
    wills: {
      last: { label: 'Issued', day: asAt, signed: false },
      living: { label: 'Signed', day: '2026-02-03', signed: true },
    },
  });
  expect(transport).toHaveBeenCalledTimes(1);
  const query = new URL(String(transport.mock.calls[0][0]));
  expect(query.pathname).toBe('/rest/v1/wills');
  expect(query.searchParams.get('user_id')).toBe('eq.a');
  expect(query.searchParams.get('select')).toBe('status,updated_at,issued_at');
  expect(query.searchParams.get('order')).toBe('created_at.desc');
  expect(query.searchParams.get('limit')).toBe('10');
});

it('never substitutes a draft for a published need or a failed will draft for an older signed one', async () => {
  kvStore.set(profileKey, {
    personalInformation: { firstName: 'Jo', lastName: 'Client', email: 'jo@example.invalid' },
  });
  kvStore.set('policies:client:a', { value: [{ categoryId: 'risk_planning' }] });
  kvStore.set('risk_planning_fna:a:latest', {
    status: 'draft',
    finalNeeds: [{ riskType: 'income', grossNeed: 100 }],
  });
  kvStore.set('will:a:last_will:old', { status: 'signed', signedAt: '2024-02-01' });
  transport.mockResolvedValueOnce(Response.json([{ status: 'failed', updated_at: asAt }]));
  const report = await readPolicySummaryInput('a', asAt);
  expect(report).toMatchObject({
    client: { name: 'Jo Client', email: 'jo@example.invalid', adviserName: '' },
    riskNeeds: null,
    wills: { last: { day: '2024-02-01', signed: true }, living: null },
  });
  expect(report?.fieldsByCategory.risk_planning.length).toBeGreaterThan(0);
});

it('reports an unreadable will instead of claiming the client has none', async () => {
  kvStore.set(profileKey, {});
  transport.mockResolvedValueOnce(Response.json({ message: 'denied' }, { status: 403 }));
  await expect(readPolicySummaryInput('a', asAt)).rejects.toThrow(/Could not read.*denied/);
});

const params = {
  clientId: 'a',
  clientName: 'Kim Client',
  asAt,
  bytes: new TextEncoder().encode('%PDF-example'),
  madeBy: 'adviser',
  now: new Date('2026-12-15T08:30:00Z'),
};

it('uploads the issued bytes to the client folder without overwriting and indexes them once', async () => {
  transport.mockResolvedValueOnce(Response.json({ Key: 'stored' }));
  const { document } = await storePolicySummary(params);
  const path = 'a/' + params.now.getTime() + '_Policy_summary_Kim_Client_' + asAt + '.pdf';
  expect(transport).toHaveBeenCalledTimes(1);
  const [url, options] = transport.mock.calls[0];
  expect(String(url)).toBe(service + '/storage/v1/object/make-91ed8379-documents/' + path);
  expect(options?.method).toBe('POST');
  expect(options?.body).toEqual(params.bytes);
  const headers = new Headers(options?.headers);
  expect(headers.get('content-type')).toBe('application/pdf');
  expect(headers.get('x-upsert')).toBe('false');
  expect(document).toMatchObject({ userId: 'a', uploadedBy: 'adviser', filePath: path });
  expect([...kvStore.entries()]).toEqual([['document:a:' + document.id, document]]);
});

it('never indexes a summary if its upload is refused', async () => {
  transport.mockResolvedValueOnce(Response.json({ message: 'storage full' }, { status: 400 }));
  await expect(storePolicySummary(params)).rejects.toThrow(/could not be stored/i);
  expect(kvStore.size).toBe(0);
});
