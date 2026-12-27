import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';
import * as harness from './helpers/contract-harness.ts';
import * as portal from './helpers/portal-jobs-harness.ts';
import * as kv from '../kv_store.tsx';
import itemRoutes from '../integrations-portal-worker-item-routes.ts';
import lifecycleRoutes from '../integrations-portal-worker-lifecycle-routes.ts';
import {
  buildPortalExtractionFieldsForBindings,
  sanitiseShadowExtraction,
} from '../integrations-portal-worker-shared.ts';

// Use the real worker gate with the synthetic bearer token in contract-harness.
const upload = vi.hoisted(() => {
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => (key === 'NW_PORTAL_WORKER_SECRET' ? 't' : undefined) },
  });
  return vi.fn();
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../integrations-portal-runtime.ts', async () => ({
  uploadPortalLiveView: (await import('./helpers/portal-jobs-harness.ts')).runtime.uploadLiveView,
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: {
      listBuckets: async () => ({ data: [] }),
      createBucket: async () => ({}),
      from: () => ({ upload }),
    },
  }),
}));

const { kvStore, multipart, request } = harness;
const { CATEGORY, CLIENT, JOB, PROVIDER, seedJob, seedCreatePrerequisites } = portal;
const app = new Hono().route('/', itemRoutes).route('/', lifecycleRoutes);
const itemKey = `portal-job-items:${JOB}`;
const jobKey = `portal-job:${JOB}`;
const item = {
  id: 'i',
  jobId: JOB,
  providerId: PROVIDER,
  providerName: 'Allan Gray',
  categoryId: CATEGORY,
  clientId: CLIENT,
  policyId: 'pol-1',
  policyNumber: 'AG-12345',
  normalizedPolicyNumber: 'AG12345',
  clientName: 'Test Client',
  status: 'queued',
};
const policy = 'items/i/policy-document';
const estate = 'items/i/estate-document';
const claim = 'items/claim';
const update = 'items/i/status';
const jobRoutes = [policy, estate, claim, update, 'status', 'live-view', 'discovery-report'];
const paths = [...jobRoutes, 'otp', 'stage', 'stage-items'];
const malformed = { raw: '{' };

function seedQueue() {
  seedJob();
  kvStore.set(itemKey, [item]);
}

async function send(
  path: string,
  body: unknown = {},
  expected = 200,
  opts: harness.RequestOptions = {},
) {
  const res = await request(
    app,
    `/portal-worker/jobs/${JOB}/${path}`,
    path === 'otp' ? opts : { method: 'POST', body, ...opts },
  );
  const result = await res.json();
  expect(res.status, JSON.stringify(result)).toBe(expected);
  return result;
}

const originalFile = globalThis.File;
beforeAll(async () => {
  await harness.alignFileGlobal();
});
afterAll(() => {
  globalThis.File = originalFile;
  vi.unstubAllGlobals();
});
beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  portal.resetPortalJobMocks();
  upload.mockResolvedValue({});
});

it.each(paths)('requires worker authentication before accessing %s', async (path) => {
  expect(await send(path, {}, 401, { auth: false })).toMatchObject({
    error: 'Unauthorized portal worker',
  });
  expect(kv.get).not.toHaveBeenCalled();
  expect(kv.set).not.toHaveBeenCalled();
});
it.each(jobRoutes)('refuses a missing job on %s', async (path) => {
  expect(await send(path, {}, 404)).toEqual({ error: 'Portal job not found' });
  expect(kv.set).not.toHaveBeenCalled();
});
it.each(paths)('reports a read failure on %s without changing state', async (path) => {
  vi.mocked(kv.get).mockRejectedValueOnce(new Error('Unavailable'));
  const { error } = await send(path, { rows: [{ premium: 120 }] }, 500);
  expect(error).toContain('Unavailable');
  expect(kv.set).not.toHaveBeenCalled();
});

it('claims pending policies once and resumes only stale work, preserving start times', async () => {
  seedQueue();
  const first = await send(claim, {}, 200, malformed);
  expect(first.item).toMatchObject({
    workerId: 'portal-worker',
    status: 'in_progress',
    currentStep: 'searching_policy',
  });
  expect(await send(claim)).toMatchObject({ item: null, summary: { inProgress: 1 } });
  kvStore.set(itemKey, [{ ...first.item, updatedAt: new Date(Date.now() - 601000).toISOString() }]);
  const resumed = await send(claim, { workerId: 'worker-2' });
  expect(resumed.item).toMatchObject({ workerId: 'worker-2', startedAt: first.item.startedAt });
  expect(kvStore.get(jobKey)).toMatchObject({
    currentItemId: 'i',
    startedAt: first.job.startedAt,
    status: 'extracting',
  });
});

it('preserves evidence across partial status updates, then advances the completed queue', async () => {
  seedQueue();
  const long = 'x'.repeat(1200);
  const meta = {
    rawData: { premium: 120 },
    extractedData: { premium: 'R120' },
    matchConfidence: 'high',
    documentAttached: true,
    documentUpdatedAt: '2026-10-01',
    documentFileName: 'schedule.pdf',
  };
  const fields = ['match', 'mismatch', 'shadow_only', 'worker_only', 'invalid'].map((status) => ({
    columnName: status,
    status,
  }));
  const patch = await send(update, {
    ...meta,
    status: 'in_progress',
    warnings: ['one', ' one ', 'two'],
    currentStep: 'reading',
    message: long,
    shadowExtraction: { fields: [null, ...fields], summary: { total: 99 } },
    artifactStatuses: [null, { id: 'a', status: 'failed', error: 'missing' }],
  });
  expect(patch.job).toMatchObject({
    status: 'extracting',
    currentStep: 'reading',
    currentPolicyNumber: item.policyNumber,
  });
  expect(patch.item).toMatchObject({
    ...meta,
    warnings: ['one', 'two'],
    warning: 'two',
    message: long.slice(0, 500),
    artifactStatuses: [
      { id: 'document_1', status: 'started' },
      { id: 'a', error: 'missing' },
    ],
    shadowExtraction: {
      summary: { total: 5, match: 1, mismatch: 1, shadowOnly: 1, workerOnly: 1, bothEmpty: 1 },
    },
  });
  const { item: kept } = await send(update, {
    status: 'invalid',
    matchConfidence: 'none',
    shadowExtraction: { fields: [] },
    warning: 'three',
  });
  expect(kept).toMatchObject({
    ...meta,
    status: 'in_progress',
    shadowExtraction: patch.item.shadowExtraction,
    warning: 'three',
  });
  const failed = await send(update, { status: 'failed', error: long });
  expect(failed.job).toMatchObject({
    status: 'staging',
    currentStep: 'ready_to_stage',
    queueSummary: { failed: 1 },
  });
  expect((await send(update, {}, 200, malformed)).item.error).toBe(long.slice(0, 1000));
  const completed = await send(update, { status: 'completed' });
  expect(completed.item).not.toHaveProperty('error');
  expect(completed.job).not.toHaveProperty('currentItemId');
  expect(kvStore.get(itemKey)).toEqual([completed.item]);
});

it('bounds comparison records and retains negative plausibility', () => {
  const text = 'x'.repeat(1200);
  const limits = {
    columnName: 120,
    fieldName: 160,
    semantic: 60,
    workerValue: 240,
    shadowValue: 240,
  };
  const strings = Object.fromEntries(Object.keys(limits).map((key) => [key, text]));
  const field = { ...strings, shadowConfidence: 'low', shadowPlausible: false };
  const payload = { fields: Array(45).fill(field), model: text, pageUrl: text, comparedAt: 'now' };
  const data = sanitiseShadowExtraction(payload);
  expect(data?.summary.bothEmpty).toBe(40);
  expect(data?.model).toHaveLength(120);
  expect(data?.pageUrl).toHaveLength(1000);
  expect(data?.comparedAt).toBe('now');
  for (const [key, limit] of Object.entries(limits)) {
    expect(data?.fields[0]).toHaveProperty(key, text.slice(0, limit));
  }
  expect(data?.fields[0]).toMatchObject({ shadowPlausible: false, shadowConfidence: 'low' });
  expect(sanitiseShadowExtraction({})).toBeUndefined();
});

it('emits only named bindings and normalises the configured selectors', () => {
  const binding = { targetFieldId: 'premium', columnName: 'Premium' };
  const fields = buildPortalExtractionFieldsForBindings([
    { ...binding, portalSelector: ' #cost ', required: true },
    { ...binding, columnName: '' },
  ]);
  expect(fields).toHaveLength(1);
  expect(fields[0]).toMatchObject({ sourceHeader: 'Premium', selector: '#cost', required: true });
  expect(fields[0]).toMatchObject({ transform: 'trim', attribute: 'text' });
});

it.each([policy, estate, update])('does not update absent items on %s', async (path) => {
  seedJob();
  expect((await send(path, {}, 404)).error).toBe('Portal job policy item not found');
});
const file = (fields: Record<string, string> = {}) =>
  multipart([
    { name: 'file', filename: 'scan.pdf', type: 'application/pdf', value: '%PDF-1.7' },
    ...Object.entries(fields).map(([name, value]) => ({ name, value })),
  ]);
it.each([policy, estate])('checks job and provider ownership before storing %s', async (path) => {
  seedJob();
  for (const mismatch of [{ jobId: 'other' }, { providerId: 'other' }]) {
    kvStore.set(itemKey, [{ ...item, ...mismatch }]);
    expect((await send(path, {}, 400, { form: file() })).error).toContain('does not belong');
  }
  expect(upload).not.toHaveBeenCalled();
});
it.each([policy, estate, 'live-view'])(
  'rejects malformed multipart and missing files on %s',
  async (path) => {
    seedQueue();
    const form = { contentType: 'multipart/form-data', body: 'bad' };
    expect((await send(path, {}, 400, { form })).error).toContain('Invalid form data');
    expect((await send(path, {}, 400)).error).toContain('file provided');
    expect(upload).not.toHaveBeenCalled();
  },
);
it.each([policy, estate])('leaves item untouched after storage refuses %s', async (path) => {
  seedQueue();
  seedCreatePrerequisites();
  upload.mockResolvedValueOnce({ error: { message: 'storage unavailable' } });
  expect((await send(path, {}, 500, { form: file() })).error).toContain('storage unavailable');
  expect(kvStore.get(itemKey)).toEqual([item]);
});

it('attaches the policy and estate records to the queued client and replaces each artifact by id', async () => {
  seedQueue();
  seedCreatePrerequisites();
  const { document } = await send(policy, {}, 200, { form: file({ documentType: 'invalid' }) });
  expect(document.storageKey).toBe(CLIENT + '/pol-1/policy_schedule.pdf');
  expect(kvStore.get('policies:client:' + CLIENT)).toMatchObject([{ document }]);
  const details = {
    documentType: 'trust_deed',
    fileName: 'deed.pdf',
    title: 'Trust',
    notes: 'Original',
    signingDate: '2022-02-03',
  };
  const fields = { ...details, artifactLabel: 'Deed', artifactId: 'trust doc' };
  const { document: deed, item: saved } = await send(estate, {}, 200, { form: file(fields) });
  expect(kvStore.get('estate_doc:' + CLIENT + ':' + deed.id)).toMatchObject(details);
  expect(saved.artifactStatuses).toMatchObject([
    { id: 'policy_schedule', documentId: document.storageKey },
    { id: 'trust_doc', documentId: deed.id },
  ]);
  const repeated = await send(estate, {}, 200, { form: file(fields) });
  expect(repeated.item.artifactStatuses).toHaveLength(2);
  expect(repeated.item.artifactStatuses[1].documentId).toBe(repeated.document.id);
});

it.each([{}, { title: ' ', artifactId: ' ', artifactLabel: ' ', documentType: 'unknown' }])(
  'uses a default estate document label without metadata (case %#)',
  async (fields) => {
    seedQueue();
    const saved = await send(estate, {}, 200, { form: file(fields) });
    expect(saved.document).toMatchObject({
      title: 'Estate document',
      documentType: 'other',
      signingDate: null,
    });
    expect(saved.item.artifactStatuses[0].id).toBe('estate_document');
  },
);

it('uploads a live view and refreshes the scoped latest pointer', async () => {
  seedJob();
  const { job } = await send('live-view', {}, 200, { form: portal.screenshot() });
  expect(portal.runtime.uploadLiveView).toHaveBeenCalledOnce();
  expect(kvStore.get(jobKey)).toMatchObject({ liveView: { url: 'https://storage/shot.png' } });
  expect(kvStore.get('portal-job:latest:' + PROVIDER + ':' + CATEGORY)).toEqual({
    jobId: JOB,
    updatedAt: job.updatedAt,
  });
});

it('returns the code just once and removes expired codes without revealing them', async () => {
  const key = 'portal-job-otp:' + JOB;
  kvStore.set(key, { otp: '012345', expiresAt: new Date(Date.now() + 60000).toISOString() });
  expect(await send('otp')).toEqual({ success: true, otp: '012345' });
  expect(await send('otp')).toEqual({ success: true, otp: null });
  kvStore.set(key, { otp: '012345', expiresAt: new Date(0).toISOString() });
  expect(await send('otp')).toEqual({ success: true, otp: null, expired: true });
  expect(kvStore.has(key)).toBe(false);
});

it('timestamps actual work and preserves progress through malformed status reports', async () => {
  seedJob();
  const queued = await send('status', { status: 'queued' });
  expect(queued.job).not.toHaveProperty('startedAt');
  const progress = {
    extractedRows: 2,
    message: 'Reading',
    currentStep: 'scan',
    warning: 'No price',
  };
  const running = await send('status', { status: 'running', ...progress });
  expect((await send('status', {}, 200, malformed)).job).toMatchObject({
    ...progress,
    startedAt: running.job.startedAt,
  });
  const failed = await send('status', { status: 'failed', error: 'Read failed' });
  expect(failed.job).toMatchObject({
    startedAt: running.job.startedAt,
    completedAt: expect.any(String),
    error: 'Read failed',
  });
});

it('distinguishes discovery from a dry run and stores bounded reports against the job', async () => {
  seedJob();
  const first = await send('discovery-report');
  expect(first.job.status).toBe('discovery_ready');
  expect(first.report).toMatchObject({ selectorCandidates: [], tableSummaries: [], warnings: [] });
  const counts = { inputCount: 1, buttonCount: 2, linkCount: 3, tableCount: 4 };
  const summary = { ...counts, candidatePolicyTables: 1, extractedRowCount: 3 };
  const input = { purpose: 'input', selector: '#n', tag: 'input', type: 'text', role: 'textbox' };
  const candidate = { ...input, label: 'Name', confidence: 'high', notes: 'first' };
  const { report, job } = await send('discovery-report', {
    mode: 'dry-run',
    summary,
    title: 'Demo',
    urlHost: 'test.invalid',
    selectorCandidates: [candidate, {}],
    tableSummaries: [{ selector: '#t', headerTexts: ['Value'], rowCount: 10 }, {}],
    warnings: Array(51).fill('Notice'),
  });
  expect(report).toMatchObject({
    summary,
    selectorCandidates: [candidate, { purpose: 'field', confidence: 'low' }],
    tableSummaries: [
      { rowCount: 10, headerTexts: ['Value'] },
      { rowCount: 0, headerTexts: [] },
    ],
  });
  expect(report.warnings).toHaveLength(50);
  expect(job).toMatchObject({
    status: 'dry_run_ready',
    extractedRows: 3,
    discoveryReportId: report.id,
  });
  expect(kvStore.get('portal-discovery-report:latest:' + JOB)).toHaveProperty(
    'reportId',
    report.id,
  );
  expect(kvStore.get('portal-discovery-report:' + report.id)).toEqual(report);
});

it.each([0, 1, 2])('stages only completed, valued policies when %i fail', async (count) => {
  seedJob();
  seedCreatePrerequisites();
  portal.seedMappingConfig();
  const completed = { ...item, status: 'completed' };
  const partial = [
    { ...completed, id: 'no-data' },
    { ...completed, id: 'empty', rawData: {} },
    { ...completed, id: 'premium-only', rawData: { premium: 210 } },
    ...Array.from({ length: count }, (_, n) => ({ ...item, id: 'failed' + n, status: 'failed' })),
  ];
  kvStore.set(itemKey, partial);
  expect((await send('stage-items', {}, 400)).error).toContain('stageable values');
  const rawData = { 'Current value': 'R 2,000', premium: 210 };
  kvStore.set(itemKey, [...partial, { ...completed, rawData }]);
  const { job, stagedRun, summary } = await send('stage-items');
  expect(job).toMatchObject({ status: 'staged', extractedRows: 1, stagedRunId: stagedRun.id });
  expect(summary.failed).toBe(count);
  expect(kvStore.get('sync-run:' + stagedRun.id)).toMatchObject({ summary: { totalRows: 1 } });
});

it('stages a retried policy without staging again what an earlier run staged', async () => {
  // Staged again, the first policy's old value would be published over whatever
  // an adviser has corrected since.
  seedJob(JOB, { stagedRunId: 'first' });
  seedCreatePrerequisites();
  portal.seedMappingConfig();
  kvStore.set('sync-run:first', { id: 'first', createdAt: '2026-01-01T09:05:00.000Z', rows: [] });
  const read = (id: string, premium: number, completedAt: string) => ({
    ...item,
    id,
    status: 'completed',
    rawData: { 'Current value': 'R 2,000', premium },
    completedAt,
  });
  kvStore.set(itemKey, [
    read('first-time', 210, '2026-01-01T09:00:00.000Z'),
    read('retried', 310, '2026-01-01T10:00:00.000Z'),
  ]);
  const { stagedRun } = await send('stage-items');
  expect(stagedRun.rows.map((row: { rawData: object }) => row.rawData)).toEqual([
    expect.objectContaining({ premium: 310 }),
  ]);
});

it('rejects missing rows and drops rows containing only metadata before staging', async () => {
  seedJob();
  seedCreatePrerequisites();
  portal.seedMappingConfig();
  await send('stage', {}, 400);
  const { stagedRun } = await send('stage', {
    rows: [{ 'Policy Number': 'AG-12345' }, { policy_number: 'AG-12345', premium: 200 }],
  });
  expect(stagedRun.summary.totalRows).toBe(1);
});
