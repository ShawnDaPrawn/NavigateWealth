/**
 * computeClientTotals raises what recalculateClientTotals swallows.
 *
 * The client totals refresh worker must not report a failed recalculation as
 * done, so it uses the arithmetic on its own, which raises. The app's own
 * paths keep calling recalculateClientTotals, which still does not throw: a
 * failed recalculation there must not fail the policy save it follows. It
 * answers false, for the one caller whose whole job is the recalculation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import * as kv from '../kv_store.tsx';
import { kvStore } from './helpers/contract-harness.ts';
import { computeClientTotals, recalculateClientTotals } from '../integrations-derive.ts';

const CLIENT = 'client-1';
const POLICIES = [
  { id: 'a', categoryId: 'retirement_pre', data: { ret_pre_3: '1000.5' } },
  { id: 'b', categoryId: 'retirement_pre', data: { ret_pre_3: '99.5' } },
  { id: 'c', categoryId: 'retirement_pre', archived: true, data: { ret_pre_3: '5000' } },
];

beforeEach(() => {
  kvStore.clear();
  vi.mocked(kv.get).mockClear();
  vi.mocked(kv.set).mockClear();
});

describe('computeClientTotals', () => {
  it('totals the policies it is given, reading nothing but the schemas', async () => {
    const totals = await computeClientTotals(POLICIES);
    expect(totals.retirement_fund_value_total).toBe(1100);
    expect(totals.risk_life_cover_total).toBe(0);
    // Once for the one category these policies are in, not for every policy and total.
    expect(vi.mocked(kv.get).mock.calls).toEqual([['config:schema:retirement_pre']]);
    expect(vi.mocked(kv.set)).not.toHaveBeenCalled();
  });

  it('leaves out a contribution that is recorded as a percentage of salary', async () => {
    const structure = (type: string) => ({
      categoryId: 'employee_benefits_retirement',
      fields: [
        { id: 'own', name: 'Employee', type, keyId: 'eb_retirement_contribution_employee' },
        { id: 'firm', name: 'Employer', type, keyId: 'eb_retirement_contribution_employer' },
      ],
    });
    const held = [
      { id: 'g', categoryId: 'employee_benefits_retirement', data: { own: '7.5', firm: '7.5' } },
    ];
    kvStore.set('config:schema:employee_benefits_retirement', structure('percentage'));
    expect((await computeClientTotals(held)).eb_total_premium).toBe(0);
    kvStore.set('config:schema:employee_benefits_retirement', structure('currency'));
    expect((await computeClientTotals(held)).eb_total_premium).toBe(15);
  });

  it('gives zero totals for no policies', async () => {
    expect((await computeClientTotals([])).retirement_fund_value_total).toBe(0);
  });

  it('raises when a schema cannot be read', async () => {
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('KV read timed out'));
    await expect(computeClientTotals(POLICIES)).rejects.toThrow('KV read timed out');
  });

  it('raises when the policies are not a list', async () => {
    await expect(computeClientTotals({ not: 'a list' })).rejects.toThrow(
      'the policies are not a list',
    );
    await expect(computeClientTotals(null)).rejects.toThrow('the policies are not a list');
  });
});

describe('recalculateClientTotals is unchanged for the app', () => {
  it('stores the same totals', async () => {
    kvStore.set(`policies:client:${CLIENT}`, POLICIES);
    await recalculateClientTotals(CLIENT);
    expect(kvStore.get(`user_profile:${CLIENT}:client_keys`)).toEqual(
      await computeClientTotals(POLICIES),
    );
  });

  it('still does not throw on a failure; it stores nothing and answers false', async () => {
    // The policies read succeeds; the first schema read fails.
    vi.mocked(kv.get)
      .mockResolvedValueOnce(POLICIES)
      .mockRejectedValueOnce(new Error('KV read timed out'));
    await expect(recalculateClientTotals(CLIENT)).resolves.toBe(false);
    expect(vi.mocked(kv.set)).not.toHaveBeenCalled();
    expect(kvStore.has(`user_profile:${CLIENT}:client_keys`)).toBe(false);
  });
});
