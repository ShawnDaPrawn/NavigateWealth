/**
 * Follow admin configuration into a worker session. Keep both routers, provider defaults,
 * worker authentication, field mapping, prompt creation and parsing real. The store and
 * remote model are local fixtures so no live policy or provider is involved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, routeRegistrations } from './helpers/contract-harness.ts';
import {
  CATEGORY,
  JOB,
  PROVIDER,
  seedCreatePrerequisites,
  seedJob,
  seedMappingConfig,
} from './helpers/portal-jobs-harness.ts';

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

const admin = (await import('../integrations-portal-flow-routes.ts')).default;
const worker = (await import('../integrations-portal-worker-brain-routes.ts')).default;
const flow = '/portal-flows/' + PROVIDER;
const scoped = flow + '?categoryId=' + CATEGORY;
const jobs = '/portal-worker/jobs/';
const model = vi.fn();
const policyNumber = '1234567890123';
const pageText = policyNumber + ' R 421.25 user@example.org 9876543210987';
const decision = {
  stage: 'search_input',
  policyNumber,
  snapshot: { candidates: [{ candidateId: 'input' }] },
};
const extraction = { policyNumber, pageText, fields: [{ columnName: 'Premium' }] };

function environment(key?: string) {
  const vars: Record<string, string | undefined> = {
    NW_PORTAL_WORKER_SECRET: 'worker-token',
    NW_GOOGLE_AI_API_KEY: key,
  };
  vi.stubGlobal('Deno', { env: { get: (name: string) => vars[name] } });
}
beforeEach(() => {
  kvStore.clear();
  seedCreatePrerequisites();
  seedJob();
  environment('model-key');
  vi.stubGlobal('fetch', model.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function result(response: Promise<Response> | Response, status = 200) {
  const res = await response;
  const data = await res.json();
  expect(res.status, JSON.stringify(data)).toBe(status);
  return data;
}
function save(body: unknown, path = scoped, status = 200) {
  return result(request(admin, path, { method: 'PUT', body }), status);
}
function run(path: string, body?: unknown, status = 200) {
  return result(
    worker.request(jobs + (path === 'claim' ? path : JOB + '/' + path), {
      headers: { 'X-Portal-Worker-Secret': 'worker-token', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    }),
    status,
  );
}
function reply(value: unknown) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  model.mockResolvedValueOnce(
    Response.json({ candidates: [{}, { content: { parts: [{}, { text }] } }] }),
  );
}
function lastPrompt(): string {
  return JSON.parse(model.mock.calls.at(-1)![1].body).contents[0].parts[0].text;
}

describe('portal configuration', () => {
  it('guards all admin flow and worker decision endpoints and rejects missing jobs', async () => {
    for (const { method, path } of routeRegistrations(admin)) {
      const url = path.replace(':providerId', PROVIDER).replace(':profileId', PROVIDER + '-env');
      expect((await request(admin, url, { method, as: 'adviser' })).status).toBe(403);
    }
    for (const { method, path } of routeRegistrations(worker)) {
      const url = path.replace(':jobId', JOB);
      expect((await request(worker, url, { method })).status).toBe(401);
      if (path.includes(':jobId')) {
        const res = await worker.request(path.replace(':jobId', 'missing'), {
          method,
          headers: { Authorization: 'Bearer worker-token' },
        });
        expect(res.status).toBe(404);
      }
    }
    expect(model).not.toHaveBeenCalled();
  });

  it('requires a known provider and a category for reset and memory', async () => {
    for (const path of [flow, flow + '/brain-memory']) {
      const method = path === flow ? 'DELETE' : 'GET';
      await result(request(admin, path, { method }), 400);
    }
    kvStore.delete('provider:' + PROVIDER);
    await run('runtime', undefined, 400);
    await run('brain/decide', decision, 400);
    for (const { method, path } of routeRegistrations(admin)) {
      const res = await result(
        request(admin, path.replace(':providerId', PROVIDER) + '?categoryId=' + CATEGORY, {
          method,
          body: method === 'PUT' ? {} : undefined,
        }),
        400,
      );
      expect(res.error).toBe('Invalid provider ID');
    }
  });

  it('migrates a legacy flow only for retirement and keeps later edits category-specific', async () => {
    const legacy = { loginUrl: 'https://provider.test/legacy', id: 'old' };
    expect((await save(legacy, flow)).flow.id).toBe('old');
    expect((await result(request(admin, scoped))).flow.loginUrl).not.toBe(legacy.loginUrl);
    const retired = flow + '?categoryId=retirement_pre';
    expect((await result(request(admin, retired))).flow).toMatchObject({
      loginUrl: legacy.loginUrl,
      id: PROVIDER + ':retirement_pre:default',
    });
    await save({}, flow);
    expect((await result(request(admin, retired))).flow.loginUrl).toBe(legacy.loginUrl);
  });

  it('normalises the saved steps, search, document destinations and field names before a worker loads them', async () => {
    const step = {
      id: 'start',
      action: 'press',
      selector: '#field',
      key: 'Enter',
      url: '/search',
      description: 'go',
      timeoutMs: 45,
      value: 'account',
    };
    const search = {
      searchPageUrl: ' /find ',
      searchInputSelector: ' #number ',
      searchInputLabels: 'Number,  Code\n',
      submitSelector: '#go',
      resultContainerSelector: '.rows',
      resultLinkSelector: 'a',
      resultPolicyNumberSelector: '.no',
      noResultsText: ['None', null, ''],
      instructions: ' exact ',
      brain: { enabled: true, goal: ' Find ', maxDecisionsPerItem: 25, rememberSelectors: false },
    };
    const steps = [
      {
        action: 'click_menu_item',
        target: 'menu',
        selector: ' #pdf ',
        text: 'Download',
        timeoutMs: 245000,
      },
      null,
    ];
    const { flow: saved } = await save({
      id: 'foreign',
      providerId: 'foreign',
      navigation: { policyListSteps: [step, { action: 'unknown' }] },
      search,
      extraction: {
        fields: [
          {
            sourceHeader: 'Value',
            labels: 'Value',
            selector: ' #val ',
            transform: 'number',
            attribute: 'data-value',
            targetFieldId: 'premium',
            targetFieldName: 'Premium',
          },
          {},
        ],
      },
      policySchedule: {
        enabled: true,
        downloadSelector: ' .download ',
        downloadLabels: ['Download'],
        downloadMenuLabels: 'PDF',
        documentType: 'statement',
        required: true,
        waitForDownloadMs: 2,
      },
      documentArtifacts: [
        null,
        { id: 'my pdf', label: ' Schedule ', steps },
        { attachTo: 'estate_documents', documentType: 'trust_deed', steps },
        { attachTo: 'estate_documents', documentType: 'statement', steps },
      ],
    });
    expect(saved).toMatchObject({
      providerId: PROVIDER,
      id: PROVIDER + ':' + CATEGORY + ':default',
      navigation: {
        policyListSteps: [
          { action: 'press', timeoutMs: 1000 },
          { action: 'wait_for_selector', id: 'step-2' },
        ],
      },
      extraction: {
        fields: [
          { columnName: 'Value', selector: '#val' },
          { columnName: 'Field 2', attribute: 'text', transform: 'trim' },
        ],
      },
      policySchedule: { downloadSelector: '.download', waitForDownloadMs: 5000, required: true },
      documentArtifacts: [
        {
          id: 'my_pdf',
          documentType: 'policy_schedule',
          steps: [{ selector: '#pdf', timeoutMs: 120000 }, { action: 'click' }],
        },
        { documentType: 'trust_deed' },
        { documentType: 'other' },
      ],
    });
    const runtime = await run('runtime');
    expect(runtime.flow.search).toMatchObject({
      searchPageUrl: '/find',
      searchInputSelector: '#number',
      searchInputLabels: ['Number', 'Code'],
      noResultsText: ['None'],
      brain: { goal: 'Find', maxDecisionsPerItem: 5, rememberSelectors: false },
    });
    expect(runtime.flow.documentArtifacts).toEqual(saved.documentArtifacts);
    expect(runtime.config).toBeNull();
    seedMappingConfig();
    seedJob(JOB, { policySchedule: { waitForDownloadMs: 'bad' } });
    const mapped = await run('runtime');
    expect(mapped.flow.policySchedule.waitForDownloadMs).toBe(30000);
    expect(
      mapped.flow.extraction.fields.map((field: { targetFieldId: string }) => field.targetFieldId),
    ).toContain('premium');
  });

  it('canonicalises credential aliases, preserves a partial update and returns only status to admins', async () => {
    const legacy = 'capital-legacy-env';
    const canonical = 'capital_legacy-env';
    const alias = flow + '/credentials/' + legacy + '?categoryId=' + CATEGORY;
    const profile = {
      id: legacy,
      label: 'Portal',
      source: 'environment',
      usernameEnvVar: 'U',
      passwordEnvVar: 'P',
      usernameSecretName: 'User',
      passwordSecretName: 'Pass',
    };
    await save({}, alias, 400);
    await result(request(admin, alias), 400);
    const { flow: saved } = await save({
      credentialProfiles: [
        profile,
        { id: canonical },
        { id: ' ' },
        { label: 'Other', source: 'bad' },
      ],
    });
    expect(saved.credentialProfiles).toMatchObject([
      { id: canonical },
      { id: 'credential_4', source: 'supabase_kv' },
    ]);
    await save({ username: 'user' }, alias, 400);
    const first = await save({ username: ' user ', password: 'fake-pass' }, alias);
    const second = await save({ username: 'updated' }, alias);
    const status = await result(request(admin, alias.replace(legacy, canonical)));
    for (const response of [first, second, status]) {
      expect(response.status).toMatchObject({
        profileId: canonical,
        hasUsername: true,
        hasPassword: true,
      });
      expect(JSON.stringify(response)).not.toContain('fake-pass');
      expect(response.status).not.toHaveProperty('username');
      expect(response.status).not.toHaveProperty('password');
    }
    const reset = await result(request(admin, scoped, { method: 'DELETE' }));
    expect(reset.flow.credentialProfiles[0]).toMatchObject({
      source: 'supabase_kv',
      id: canonical,
    });
    seedJob(JOB, { credentialProfileId: legacy });
    kvStore.delete('portal-credential:' + PROVIDER + ':' + canonical);
    expect((await run('runtime')).credentials).toEqual({
      username: 'updated',
      password: 'fake-pass',
    });
    kvStore.delete('portal-credential:' + PROVIDER + ':' + legacy);
    await run('runtime', undefined, 400);
  });
});

describe('portal worker decisions', () => {
  it('claims the oldest queued job of the requested mode only once', async () => {
    seedJob('a', { status: 'queued', runMode: 'run', createdAt: '2026-02-01' });
    seedJob('b', { status: 'queued', runMode: 'dry-run' });
    seedJob('c', { status: 'queued', runMode: 'run', startedAt: '2025-12-31' });
    const claimed = await run('claim', { runMode: 'run', workerId: 'first' });
    expect(claimed.job).toMatchObject({
      id: 'c',
      workerId: 'first',
      status: 'running',
      startedAt: '2025-12-31',
    });
    expect(kvStore.get('portal-job:c')).toEqual(claimed.job);
    expect((await run('claim', { runMode: 'run' })).job.id).toBe('a');
    expect((await run('claim', { runMode: 'run' })).job).toBeNull();
    expect((await run('claim', {})).job.id).toBe('b');
  });

  it('rejects incomplete observations and refuses to contact the model when disabled or unavailable', async () => {
    for (const bad of [
      {},
      { stage: 'search_input' },
      { stage: 'search_result', policyNumber },
      { ...decision, snapshot: {} },
    ])
      await run('brain/decide', bad, 400);
    for (const bad of [{}, { policyNumber }, { policyNumber, pageText, fields: [null] }])
      await run('page-extract', bad, 400);
    await save({ search: { brain: { enabled: false } } });
    expect((await run('brain/decide', decision)).decision.action).toBe('stop_uncertain');
    await save({ search: { brain: { enabled: true } } });
    environment();
    expect((await run('brain/decide', decision)).available).toBe(false);
    expect((await run('page-extract', extraction)).fields).toEqual([]);
    expect(model).not.toHaveBeenCalled();
  });

  it('limits choices to observed candidates and removes personal fields from the prompt', async () => {
    const candidate = {
      candidateId: 'input',
      selector: '#num',
      tag: 'input',
      type: 'text',
      role: 'search',
      placeholder: 'Code',
      name: 'no',
      id: 'n',
      ariaLabel: 'Number',
      title: 'Number',
      text: pageText,
      nearbyText: 'R 45',
    };
    const choice = {
      action: 'use_candidate',
      candidateId: 'input',
      confidence: 'high',
      reason: 'Policy number',
    };
    reply(choice);
    const accepted = await run('brain/decide', {
      ...decision,
      snapshot: { candidates: [candidate, {}], visible: true },
    });
    expect(accepted.decision).toEqual(choice);
    expect(lastPrompt()).toContain(policyNumber);
    expect(lastPrompt()).toContain('[REDACTED_EMAIL]');
    expect(lastPrompt()).toContain('[REDACTED_AMOUNT]');
    expect(lastPrompt()).not.toMatch(/user@example\.org|9876543210987|R 421\.25|R 45/);
    for (const response of [
      { ...choice, candidateId: 'invented' },
      { action: 'unexpected' },
      'invalid response',
    ]) {
      reply(response);
      expect((await run('brain/decide', decision)).decision).toMatchObject({
        action: 'stop_uncertain',
        candidateId: null,
      });
    }
  });

  it('counts successful assisted decisions separately and prioritises the most used selectors', async () => {
    await run('brain/memory', {}, 400);
    const memoryKey = 'portal-brain-memory:' + PROVIDER + ':' + CATEGORY;
    kvStore.set(memoryKey, { stats: null });
    for (const stage of ['search_input', 'search_result']) {
      await run('brain/memory', { stage }, 400);
      for (const source of ['manual', 'deterministic', 'brain']) {
        await run('brain/memory', {
          stage,
          selector: '#top',
          source,
          label: 'Number',
          notes: 'Exact',
        });
      }
      await run('brain/memory', { stage, selector: '#other' });
      await run('brain/memory', { stage, selector: '#top' });
    }
    reply({ action: 'stop_uncertain' });
    await run('brain/decide', { ...decision, stage: 'search_result' });
    expect(lastPrompt()).toContain('#top');
    const { summary } = await result(request(admin, flow + '/brain-memory?categoryId=' + CATEGORY));
    expect(summary).toMatchObject({
      successfulDecisions: 6,
      brainCalls: 1,
      searchInputHints: 2,
      searchResultHints: 2,
      lastSearchInputSelector: '#top',
      lastResultSelector: '#top',
    });
    expect(kvStore.get(memoryKey)).toMatchObject({
      searchInputHints: [{ successCount: 4, label: 'Number' }, { successCount: 1 }],
    });
  });

  it('extracts only requested columns without changing the underlying policy or job', async () => {
    const before = structuredClone([...kvStore]);
    const premium = {
      columnName: 'Premium',
      fieldName: 'Monthly',
      semantic: 'currency',
      labels: ['Amount'],
      required: true,
    };
    reply({
      fields: [
        { columnName: 'Premium', value: ' R 421.25 ', confidence: 'high', evidence: 'Amount' },
        { columnName: 'Count', confidence: 'unknown' },
        {},
        { columnName: 'Unrequested', value: 'drop' },
      ],
    });
    const response = await run('page-extract', {
      ...extraction,
      pageUrl: 'https://provider.test',
      pageTitle: 'Policy',
      fields: [premium, { columnName: 'Count' }, null],
    });
    expect(response.fields).toEqual([
      { columnName: 'Premium', value: 'R 421.25', confidence: 'high', evidence: 'Amount' },
      { columnName: 'Count', value: '', confidence: 'low' },
    ]);
    expect(lastPrompt()).toContain(policyNumber + ' R 421.25');
    expect(lastPrompt()).toContain('[REDACTED_ID]');
    expect(lastPrompt()).not.toMatch(/user@example\.org|9876543210987/);
    for (const malformed of ['not JSON', {}]) {
      reply(malformed);
      expect((await run('page-extract', extraction)).fields).toEqual([]);
    }
    expect([...kvStore]).toEqual(before);
  });

  it.each([
    ['brain/decide', decision],
    ['page-extract', extraction],
  ] as const)('rejects failed or empty model responses on %s', async (path, body) => {
    for (const [response, expected] of [
      [Response.json({ error: { message: 'busy' } }, { status: 429 }), 'busy'],
      [new Response('down', { status: 503 }), 'HTTP 503'],
      [Response.json({}), 'usable text'],
    ] as const) {
      model.mockResolvedValueOnce(response);
      const failure = await run(path, body, 500);
      expect(failure.error).toContain(expected);
    }
  });
});
