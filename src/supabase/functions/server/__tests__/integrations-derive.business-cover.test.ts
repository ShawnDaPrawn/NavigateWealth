/**
 * Business cover is not the client's own cover (owner, 2026-12-12).
 *
 * A risk policy marked key person, buy and sell or contingent liability pays a
 * business, a partner or a creditor, not the client's family. The client's
 * cover totals (and so a Risk FNA's existing cover) count personal cover only.
 * The premiums still count: the client's book of policies costs what it costs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { kvStore } from './helpers/contract-harness.ts';
import { computeClientTotals } from '../integrations-derive.ts';

const RISK_SCHEMA = {
  categoryId: 'risk_planning',
  fields: [
    { id: 'num', name: 'Policy Number', type: 'text' },
    { id: 'why', name: 'Purpose', type: 'dropdown', keyId: 'risk_policy_purpose' },
    { id: 'life', name: 'Life Cover', type: 'currency', keyId: 'risk_life_cover' },
    { id: 'dis', name: 'Capital Disability', type: 'currency', keyId: 'risk_disability' },
    { id: 'prem', name: 'Premium', type: 'currency', keyId: 'risk_monthly_premium' },
  ],
};

const personal = {
  id: 'p1',
  categoryId: 'risk_planning',
  data: { why: 'Personal', life: '4000000', dis: '1000000', prem: '2000' },
};
const unmarked = { id: 'p2', categoryId: 'risk_planning', data: { life: '500000', prem: '300' } };
const buyAndSell = {
  id: 'b1',
  categoryId: 'risk_planning',
  data: { why: 'Buy and sell', life: '3000000', dis: '3000000', prem: '1500' },
};

beforeEach(() => {
  kvStore.clear();
  kvStore.set('config:schema:risk_planning', RISK_SCHEMA);
});

describe('computeClientTotals and business cover', () => {
  it('counts personal and unmarked cover, never business cover', async () => {
    const totals = await computeClientTotals([personal, unmarked, buyAndSell]);
    expect(totals.risk_life_cover_total).toBe(4500000);
    expect(totals.risk_disability_total).toBe(1000000);
  });

  it('still counts the premiums of business cover', async () => {
    const totals = await computeClientTotals([personal, unmarked, buyAndSell]);
    expect(totals.risk_total_premium).toBe(3800);
  });

  it('reads a purpose captured under the default field id', async () => {
    const onDefaultId = {
      id: 'b2',
      categoryId: 'risk_planning',
      data: { rp_purpose: 'Key person', life: '2000000', prem: '900' },
    };
    const totals = await computeClientTotals([personal, onDefaultId]);
    expect(totals.risk_life_cover_total).toBe(4000000);
  });

  it('counts every policy when the structure has no purpose field', async () => {
    kvStore.set('config:schema:risk_planning', {
      ...RISK_SCHEMA,
      fields: RISK_SCHEMA.fields.filter((field) => field.id !== 'why'),
    });
    const totals = await computeClientTotals([personal, buyAndSell]);
    expect(totals.risk_life_cover_total).toBe(7000000);
  });
});
