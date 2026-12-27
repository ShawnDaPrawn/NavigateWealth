/**
 * integrations-sync-engine.ts — A Lock Holds For Every Source
 * ===========================================================
 *
 * `lockedFields` is how an adviser says "I checked this value against the
 * statement; do not let an automated source move it". The engine used to honour
 * that for spreadsheet uploads and ignore it for portal runs, so the next
 * portal sweep silently overwrote exactly the values someone had deliberately
 * pinned — the one case where the lock most needed to hold.
 *
 * This suite pins the rule in both places it has to hold: when a run is STAGED
 * (a locked field must not become a proposed change) and when a run is
 * PUBLISHED (a locked field must not be written even if a diff reached the
 * row). Both are checked with source 'portal', which is the case that was wrong.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

vi.mock('../integrations-derive.ts', () => ({
  recalculateClientTotals: vi.fn(async () => true),
}));

const { buildSyncRun, publishSyncRun } = await import('../integrations-sync-engine.ts');
const { recalculateClientTotals } = await import('../integrations-derive.ts');
const kv = await import('../kv_store.tsx');

const CLIENT = '11111111-2222-4333-8444-555555555555';
const PROVIDER = 'allan-gray';
const CATEGORY = 'retirement_pre';

const fields = [
  { id: 'policy_number', name: 'Policy Number', type: 'text' },
  { id: 'current_value', name: 'Current Value', type: 'currency' },
];

/** One policy whose current value the adviser has locked. */
function seedPolicy(lockedFields: string[]) {
  kvStore.set(`policies:client:${CLIENT}`, [
    {
      id: 'pol-1',
      clientId: CLIENT,
      providerId: PROVIDER,
      categoryId: CATEGORY,
      archived: false,
      lockedFields,
      data: { policy_number: 'AG-1', current_value: 100 },
    },
  ]);
}

const fieldBindings = [
  {
    targetFieldId: 'policy_number',
    columnName: 'Policy Number',
    targetFieldName: 'Policy Number',
  },
  {
    targetFieldId: 'current_value',
    columnName: 'Current Value',
    targetFieldName: 'Current Value',
  },
];

/** A portal run proposing a NEW current value for that policy. */
const buildPortalRun = (rawRows = [{ 'Policy Number': 'AG-1', 'Current Value': 250 }]) =>
  buildSyncRun({
    provider: { id: PROVIDER, name: 'Allan Gray' },
    providerId: PROVIDER,
    categoryId: CATEGORY,
    fileName: 'portal-run',
    source: 'portal',
    rawRows,
    fieldMapping: { 'Policy Number': 'policy_number', 'Current Value': 'current_value' },
    fieldBindings,
    settings: {},
  } as Parameters<typeof buildSyncRun>[0]);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  // The engine reads the category schema from KV, so the fixture controls which
  // field is the policy number rather than inheriting a default.
  kvStore.set(`config:schema:${CATEGORY}`, { categoryId: CATEGORY, fields });
});

describe('locked fields — staging', () => {
  it('does not propose a change to a locked field on a portal run', async () => {
    seedPolicy(['current_value']);
    const run = await buildPortalRun();

    const row = run.rows[0];
    expect(row.diffs.map((diff) => diff.fieldId)).not.toContain('current_value');
  });

  it('says why, rather than dropping the value silently', async () => {
    seedPolicy(['current_value']);
    const run = await buildPortalRun();

    expect(run.rows[0].warnings.join(' ')).toContain('locked');
  });

  it('still proposes a change when nothing is locked', async () => {
    seedPolicy([]);
    const run = await buildPortalRun();

    expect(run.rows[0].diffs.map((diff) => diff.fieldId)).toContain('current_value');
  });
});

describe('locked fields — publishing', () => {
  it('leaves the stored value untouched when the field is locked', async () => {
    seedPolicy([]);
    const run = await buildPortalRun();
    expect(run.rows[0].diffs.length).toBeGreaterThan(0);

    // Lock it AFTER staging: the publish step is the last line of defence, and
    // an adviser can lock a value while a run is sitting in review.
    seedPolicy(['current_value']);
    await publishSyncRun({ ...run, source: 'portal' }, { rowIds: [run.rows[0].id] });

    const stored = kvStore.get(`policies:client:${CLIENT}`) as Array<{
      data: Record<string, unknown>;
    }>;
    expect(stored[0].data.current_value).toBe(100);
  });

  it('marks the row skipped rather than reporting a successful publish', async () => {
    seedPolicy([]);
    const run = await buildPortalRun();
    seedPolicy(['current_value']);

    const published = await publishSyncRun(
      { ...run, source: 'portal' },
      {
        rowIds: [run.rows[0].id],
      },
    );

    expect(published.rows[0].publishStatus).toBe('skipped');
  });

  it('writes the value when it is not locked', async () => {
    seedPolicy([]);
    const run = await buildPortalRun();
    await publishSyncRun({ ...run, source: 'portal' }, { rowIds: [run.rows[0].id] });

    const stored = kvStore.get(`policies:client:${CLIENT}`) as Array<{
      data: Record<string, unknown>;
    }>;
    expect(stored[0].data.current_value).toBe(250);
  });
});

describe('a policy changed after the run was read', () => {
  const stored = () =>
    (kvStore.get(`policies:client:${CLIENT}`) as Array<{ data: Record<string, unknown> }>)[0].data
      .current_value;

  it('goes back to the reviewer with the figure now on the policy', async () => {
    seedPolicy([]);
    const run = await buildPortalRun(); // 100 on the policy, 250 proposed
    // The adviser corrects the policy while the run waits in the Inbox.
    (kvStore.get(`policies:client:${CLIENT}`) as Array<{ data: object }>)[0].data = {
      policy_number: 'AG-1',
      current_value: 180,
    };

    const held = (await publishSyncRun(run, { rowIds: [run.rows[0].id] })).rows[0];
    expect(stored()).toBe(180);
    expect(held.publishStatus).toBe('pending');
    expect(held.diffs).toMatchObject([{ oldValue: 180, newValue: 250 }]);
    expect(held.warnings.join()).toContain(
      'Current Value changed on the policy after this was read',
    );

    // Accepted again, now against the right figure.
    await publishSyncRun(run, { rowIds: [run.rows[0].id] });
    expect(stored()).toBe(250);
  });

  it('keeps the first of two rows for one policy and holds the second for a person', async () => {
    seedPolicy([]);
    const run = await buildPortalRun([
      { 'Policy Number': 'AG-1', 'Current Value': 250 },
      { 'Policy Number': 'AG-1', 'Current Value': 900 },
    ]);
    const rows = (await publishSyncRun(run)).rows;
    expect(stored()).toBe(250);
    expect(rows.map((row) => row.publishStatus)).toEqual(['published', 'pending']);
  });
});

describe('a run over more than one client', () => {
  const OTHER = 'policies:client:other';
  const values = () =>
    [`policies:client:${CLIENT}`, OTHER].map(
      (key) => (kvStore.get(key) as Array<{ data: Record<string, unknown> }>)[0].data,
    );
  const seedBoth = async () => {
    seedPolicy([]);
    const [policy] = kvStore.get(`policies:client:${CLIENT}`) as Array<{ data: object }>;
    const data = { policy_number: 'AG-2', current_value: 100 };
    kvStore.set(OTHER, [{ ...policy, id: 'pol-2', clientId: 'other', data }]);
    return buildPortalRun([
      { 'Policy Number': 'AG-1', 'Current Value': 250 },
      { 'Policy Number': 'AG-2', 'Current Value': 250 },
    ]);
  };

  it('keeps an edit made to one client while another is being written', async () => {
    const run = await seedBoth();
    vi.mocked(recalculateClientTotals).mockImplementationOnce(async () => {
      const [policy] = kvStore.get(OTHER) as Array<{ data: object }>;
      kvStore.set(OTHER, [{ ...policy, data: { ...policy.data, note: 'Typed just now' } }]);
      return true;
    });
    await publishSyncRun(run);
    expect(values()[1]).toMatchObject({ current_value: 250, note: 'Typed just now' });
  });

  it('keeps a row to accept again when its policy could not be saved, and writes the others', async () => {
    const run = await seedBoth();
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('store offline'));
    const { rows } = await publishSyncRun(run);
    expect(rows.map((row) => row.publishStatus)).toEqual(['pending', 'published']);
    expect(rows[0].warnings.join()).toContain('could not be saved, so nothing was written');
    expect(values().map((data) => data.current_value)).toEqual([100, 250]);
  });
});
