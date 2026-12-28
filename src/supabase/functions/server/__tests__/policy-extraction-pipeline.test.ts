import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import app from '../integrations-policy-extraction-routes.ts';
import { extractPolicyDocument } from '../policy-extraction-service.ts';
import { callOpenAIExtraction } from '../policy-extraction-openai.ts';
import type { KvPolicy } from '../integrations-types.ts';

// Exercise the real handlers, schema resolution, provider prompts and model parser.
const download = vi.hoisted(() => vi.fn());
const send = vi.fn();
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'FORBIDDEN',
  ),
}));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ storage: { from: () => ({ download }) } }),
}));

const key = 'policies:client:c';
const path = '/policy-extraction/';
const ids = { clientId: 'c', policyId: 'p' };
const provider = { providerId: 'd', providerName: 'Discovery Life' };
const policy = {
  ...provider,
  id: 'p',
  clientId: 'c',
  categoryId: 'risk_planning',
  document: { storageKey: 'c/p.pdf', fileName: 'p.pdf' },
  data: { rp_1: '123', rp_6: 5, rp_inception: '', rp_2: null },
};
const seed = (overrides = {}) => kvStore.set(key, [{ ...policy, ...overrides }]);
const past = { status: 'completed', confidence: 0.75, extractedAt: '2025-01-01' };
const field = (value: unknown, confidence = 0.9) => ({ value, confidence });
const snap = (f: string, v: unknown, c = 0.75) => ({ k: f, f, n: f, v, c });
const chat = (content: string) => Response.json({ choices: [{ message: { content } }] });
const say = (text: string) => {
  const content = [{ type: 'output_text', text }];
  send.mockResolvedValueOnce(Response.json({ output: [{ type: 'message', content }] }));
};
const respond = (data: unknown) => say(JSON.stringify(data));
async function call(route: string, body?: unknown, status = 200) {
  const res = await request(app, route, body === undefined ? {} : { method: 'POST', body });
  const json = await res.json();
  expect(res.status, JSON.stringify(json)).toBe(status);
  return json;
}
const extract = () => call(path + 'extract', ids);
const history = () => call(path + 'history?policyId=p&clientId=c');
const warningCodes = (warnings: { code: string }[]) => warnings.map((w) => w.code).sort();

beforeEach(() => {
  vi.resetAllMocks();
  kvStore.clear();
  seed();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  vi.stubGlobal('fetch', send);
  const data = { arrayBuffer: async () => Uint8Array.of(37, 80, 68, 70).buffer };
  download.mockResolvedValue({ data });
});
afterEach(() => vi.unstubAllGlobals());

it('applies provider overrides before computing benefit confidence and diffs', async () => {
  const benefitMappings = { Life: 'risk_life_cover', Income: 'risk_temporary_icb' };
  const terms = { ...provider, benefitMappings };
  await call('/provider-terminology', terms);
  expect(await call('/provider-terminology')).toMatchObject({ terminologies: [terms] });
  expect(await call('/provider-terminology?providerId=d')).toMatchObject({ terminology: terms });
  respond({
    policyNumber: field(123),
    premiumAmount: field(0),
    policyStartDate: field('2999-01-01'),
    providerName: field('Other'),
    premiumFrequency: field('YEARLY'),
    overallConfidence: 0.4,
    benefits: [
      { providerTermName: field('Life'), coverAmount: field(1000, 1) },
      { providerTermName: field(' income '), coverAmount: field(500, 0.8) },
      { canonicalType: field('other', 0.1), coverAmount: field(200) },
      { canonicalType: field('other') },
      {},
    ],
  });
  const { extraction, diff, fieldMappings } = await extract();
  expect(download).toHaveBeenCalledWith('c/p.pdf');
  // The whole document goes out once, in the form the service takes, and is not kept there.
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0][0]).toBe('https://api.openai.com/v1/responses');
  const { input, store } = JSON.parse(send.mock.calls[0][1].body);
  expect(store).toBe(false);
  expect(input[0].content).toContain('Discovery');
  expect(input[1].content).toEqual([
    {
      type: 'input_file',
      filename: 'policy_document.pdf',
      file_data: 'data:application/pdf;base64,JVBERg==',
    },
    { type: 'input_text', text: expect.stringContaining('Return ONLY valid JSON') },
  ]);
  expect(fieldMappings).toMatchObject([
    { schemaFieldId: 'rp_1', currentValue: '123' },
    { schemaFieldId: 'rp_6', value: 0 },
    { schemaFieldId: 'rp_inception', value: '2999-01-01' },
    { schemaFieldId: 'rp_2', value: 1000, confidence: 0.95 },
    { schemaFieldId: 'rp_5', value: 500, confidence: 0.8 },
  ]);
  expect(diff).toMatchObject([{ schemaFieldId: 'rp_6', oldValue: 5, newValue: 0 }]);
  expect(warningCodes(extraction.validationWarnings)).toEqual([
    'ANNUAL_PREMIUM',
    'DUPLICATE_CANONICAL_KEY',
    'FUTURE_INCEPTION',
    'LOW_CONFIDENCE_BENEFITS',
    'LOW_OVERALL_CONFIDENCE',
    'PROVIDER_MISMATCH',
    'ZERO_PREMIUM',
  ]);
  expect(kvStore.get(key)).toMatchObject([{ data: policy.data, extraction }]);
});

it('uses custom labels for top-level fields, skipping blanks and zero confidence', async () => {
  seed({ providerName: 'Discovery', extraction: past });
  kvStore.set('config:schema:risk_planning', {
    fields: [
      { id: 'num', name: 'Reference' },
      { id: 'cost', name: 'Monthly Premium' },
      { id: 'date', name: 'Start Date' },
      { id: 'cover', keyId: 'life' },
    ],
  });
  respond({
    policyNumber: field(' '),
    premiumAmount: field(500001),
    premiumFrequency: field('annual'),
    policyStartDate: field('2000-02-01'),
    providerName: field('Discovery'),
    benefits: [{ canonicalType: field('life'), coverAmount: field(50) }],
  });
  const { fieldMappings, extraction } = await extract();
  expect(fieldMappings).toMatchObject([
    { schemaFieldId: 'cost', value: 500001 },
    { schemaFieldId: 'date', value: '2000-02-01' },
    { schemaFieldName: 'cover', value: 50 },
  ]);
  expect(warningCodes(extraction.validationWarnings)).toEqual(['ANNUAL_PREMIUM', 'HIGH_PREMIUM']);
  respond({
    premiumAmount: field(1, 0),
    policyNumber: field(null),
    premiumFrequency: field('monthly'),
  });
  expect((await extract()).fieldMappings).toEqual([]);
});

it('warns on unknown schemas while retaining the raw data and inferred confidence', async () => {
  seed({ categoryId: 'legacy', providerName: '' });
  const data = {
    providerName: field('Example', 1),
    benefits: [{ canonicalType: field('life', 0.5) }, {}],
  };
  respond(data);
  expect(await extract()).toMatchObject({
    extraction: {
      extractedData: data,
      confidence: 0.75,
      validationWarnings: [{ code: 'NO_FIELD_MAPPINGS', severity: 'error' }],
    },
    fieldMappings: [],
  });
});

it('retains the last ten attempts and at most 50 fields of the previous applied result', async () => {
  const extraction = {
    ...past,
    appliedAt: past.extractedAt,
    appliedFields: ['x'],
    validationWarnings: [{}],
  };
  const extractionHistory = Array.from({ length: 10 }, (_, id) => ({ id }));
  const lastFieldMappingsSnapshot = Array.from({ length: 51 }, (_, i) => snap('f' + i, i));
  seed({ extraction, extractionHistory, lastFieldMappingsSnapshot });
  download.mockResolvedValueOnce({ error: { message: 'missing file' } });
  expect(await extract()).toMatchObject({ historyCount: 10, fieldMappings: [], diff: [] });
  const { history: entries, currentExtraction } = await history();
  expect(entries[0].id).toBe(1);
  expect(entries[9]).toMatchObject({ fieldsMapped: 1, warningCount: 1, wasApplied: true });
  expect(entries[9].fieldMappingsSnapshot).toEqual(lastFieldMappingsSnapshot.slice(0, 50));
  expect(currentExtraction.errorMessage).toContain('missing file');
  expect(send).not.toHaveBeenCalled();
  respond({});
  expect((await extract()).extraction.status).toBe('completed');
  expect((await history()).history.at(-1)).toMatchObject({ status: 'failed', wasApplied: false });
});

it('orders changes before unchanged fields and distinguishes missing and legacy snapshots', async () => {
  const left = [snap('removed', 0), snap('same', 2), snap('value', 5)];
  const right = [{ ...snap('added', false), n: '' }, snap('same', '2'), snap('value', 1, 0.5)];
  const extractionHistory = [
    { ...past, id: 'old', fieldMappingsSnapshot: left },
    { ...past, id: 'new', fieldMappingsSnapshot: right },
    { ...past, id: 'legacy' },
  ];
  seed({ extractionHistory, extraction: past, lastFieldMappingsSnapshot: right });
  const compare = (l: string, r: string, status = 200) =>
    call(path + 'compare?policyId=p&clientId=c&leftId=' + l + '&rightId=' + r, undefined, status);
  const live = await compare('old', 'current');
  expect(live.fields).toMatchObject([
    { fieldName: 'added', leftValue: null, rightValue: false, confidenceDelta: 0.75 },
    { leftValue: 0, rightValue: null, confidenceDelta: -0.75 },
    { leftValue: 5, rightValue: 1, confidenceDelta: -0.25 },
    { schemaFieldId: 'same', changed: false },
  ]);
  expect(await compare('old', 'new')).toEqual(live);
  expect((await compare('old', 'legacy')).fields[0].rightValue).toBeNull();
  expect((await compare('legacy', 'new')).fields[0].leftValue).toBeNull();
  expect((await compare('old', 'missing', 404)).error).toContain('Right entry');
  seed({ extractionHistory });
  expect((await compare('legacy', 'current')).message).toContain('unavailable');
});

it('aggregates only active policies, completed confidences and fields below 50%', async () => {
  const completed = { ...policy, extraction: past };
  kvStore.set('policies:client:other', {});
  kvStore.set(key, [
    { providerId: 'unprocessed' },
    { ...policy, archived: true },
    { ...policy, extraction: { status: 'pending' } },
    { ...policy, extraction: { status: 'failed', extractedAt: '2024-01-01' } },
    {
      ...completed,
      lockedFields: ['a'],
      lastFieldMappingsSnapshot: [snap('a', 1, 0.2), snap('b', 2, 0.4), snap('c', 3, 0.5)],
    },
    {
      ...completed,
      extraction: { ...past, confidence: 0.5, validationWarnings: [{}] },
      lastFieldMappingsSnapshot: [snap('a', 1, 0.8)],
    },
    completed,
  ]);
  const stats = await call(path + 'quality-stats');
  expect(stats.overview).toMatchObject({
    totalPolicies: 6,
    totalWithDocuments: 5,
    totalLockedFields: 1,
    completedExtractions: 3,
    failedExtractions: 1,
    avgConfidence: 0.67,
    successRate: 60,
  });
  expect(stats.providerStats).toMatchObject([
    { totalWarnings: 1, totalFieldsMapped: 4 },
    { successRate: 0, avgConfidence: 0 },
  ]);
  expect(stats.lowConfidenceFields).toMatchObject([
    { fieldId: 'b', lowConfidenceRate: 100 },
    { fieldId: 'a', lowConfidenceRate: 50, avgConfidence: 0.5 },
  ]);
  expect(stats.timeline).toHaveLength(4);
  expect(stats.timeline[0].status).toBe('failed');
});

async function bulkEvents() {
  const res = await request(app, path + 'bulk-reextract', {
    method: 'POST',
    body: { providerId: 'd', dryRun: false },
  });
  expect(res.headers.get('content-type')).toContain('application/x-ndjson');
  return (await res.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
}

it('counts failed document reads as failures even when the next policy completes', async () => {
  kvStore.set(key, [policy, { ...policy, id: 'next' }]);
  download.mockRejectedValueOnce(new Error('Unavailable'));
  respond({});
  const events = await bulkEvents();
  expect(events.filter((e) => e.type === 'result')).toMatchObject([
    { policyId: 'p', status: 'failed' },
    { policyId: 'next', status: 'completed' },
  ]);
  expect(events.at(-1)).toMatchObject({
    type: 'complete',
    totalProcessed: 2,
    successCount: 1,
    failCount: 1,
  });
});

it('streams per-policy results and archives snapshots even after a candidate disappears', async () => {
  const snapshot = [snap('num', 2)];
  const applied = { ...past, appliedFields: ['num'] };
  kvStore.set('policies:client:invalid', {});
  kvStore.set(key, [
    { ...policy, archived: true, id: 'archive' },
    { ...policy, id: 'other', providerId: 'other' },
    { ...policy, clientId: 'missing', id: 'gone' },
    { ...policy, extraction: applied, lastFieldMappingsSnapshot: snapshot },
    { ...policy, id: 'retry', extraction: { status: 'failed' }, extractionHistory: [past] },
    { ...policy, id: 'first' },
  ]);
  respond({ policyNumber: field('P1') });
  respond({});
  respond({});
  const events = await bulkEvents();
  expect(events[0]).toEqual({ type: 'start', total: 4, providerId: 'd' });
  expect(events.filter((e) => e.type === 'result')).toMatchObject([
    { policyId: 'gone', status: 'skipped' },
    { policyId: 'p', status: 'completed', confidence: 0.9 },
    { policyId: 'retry', status: 'completed' },
    { policyId: 'first', status: 'completed' },
  ]);
  expect(events.at(-1)).toMatchObject({ type: 'complete', successCount: 3, failCount: 0 });
  expect((await history()).history).toMatchObject([
    { fieldsMapped: 1, fieldMappingsSnapshot: snapshot },
  ]);
});

const emptyResult = { benefits: [], overallConfidence: 0.5 };

it('joins fenced text blocks and ignores unknown output types', async () => {
  const content = [
    {},
    { type: 'text' },
    { type: 'text', text: '```json\n{' },
    { type: 'output_text', text: '}\n```' },
  ];
  send.mockResolvedValueOnce(
    Response.json({ output: [{}, { type: 'message' }, { type: 'message', content }] }),
  );
  expect((await callOpenAIExtraction('pdf', 'prompt')).data).toEqual(emptyResult);
  expect(send).toHaveBeenCalledTimes(1);
});

it('asks once more, with the same request, when an answer cannot be read', async () => {
  respond(null);
  say('```\n{"benefits":false}\n```');
  expect((await callOpenAIExtraction('pdf', 'prompt')).data).toEqual(emptyResult);
  const [first, second] = send.mock.calls;
  expect(second).toEqual(first);
});

it('names the model that answered, also when that was the second choice', async () => {
  send.mockResolvedValueOnce(new Response('busy', { status: 503 }));
  send.mockResolvedValueOnce(chat('{"model":"from the document"}'));
  const { extraction } = await extract();
  const asked = JSON.parse(send.mock.calls[1][1].body);
  expect(extraction).toMatchObject({ status: 'completed', model: asked.model });
  expect(asked.store).toBe(false);
});

it.each([
  ['an empty answer', () => Response.json({}), 'empty content'],
  ['a refused request', () => new Response('quota', { status: 429 }), 'rate limit exceeded'],
])('records %s as a failed reading', async (_, answer, reason) => {
  send.mockImplementation(async (url: string) =>
    url.endsWith('/responses') ? new Response('', { status: 503 }) : answer(),
  );
  expect((await extract()).extraction).toMatchObject({
    status: 'failed',
    confidence: 0,
    extractedData: null,
    errorMessage: expect.stringMatching(new RegExp('^AI extraction failed: .*' + reason)),
  });
});

it('says why an answer could not be read without quoting the document', async () => {
  say('Jane Doe holds this policy');
  say('Jane Doe holds this policy');
  const { errorMessage } = (await extract()).extraction;
  expect(errorMessage).toContain('Failed to parse AI extraction response: not valid JSON');
  expect(errorMessage).not.toContain('Jane');
});

it('stops early for absent files or missing configuration', async () => {
  await expect(extractPolicyDocument({} as KvPolicy)).rejects.toThrow('no attached document');
  download.mockResolvedValueOnce({ data: null });
  expect((await extract()).extraction.errorMessage).toContain('Unknown error');
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  await expect(callOpenAIExtraction('pdf', 'prompt')).rejects.toThrow('OPENAI_API_KEY');
  expect(send).not.toHaveBeenCalled();
});
