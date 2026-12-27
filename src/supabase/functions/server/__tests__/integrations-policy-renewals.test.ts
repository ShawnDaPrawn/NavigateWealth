import { describe, expect, it, vi } from 'vitest';
import { collectPolicyRenewals, nextAnniversary } from '../integrations-policy-renewals.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

describe('policy renewal calendar', () => {
  const date = '2022-01-07';
  it('reads valid active policies across clients using saved and built-in fields', () => {
    const fields = [
      { id: 'other' },
      { id: 'date', name: 'Issued', type: 'DATE_INCEPTION' },
      { id: 'commence', name: 'Commencement' },
      { id: 'begin', name: 'Cover Start Date' },
      { id: 'number', name: 'Policy No.' },
      { id: 'ref', name: 'Reference' },
    ];
    const schemas = [null, {}, { categoryId: 'empty' }, { categoryId: 'custom', fields }];
    const custom = {
      id: 'a',
      clientId: 'x',
      categoryId: 'custom',
      data: { date: 'bad', begin: date, ref: 'R1' },
    };
    const medical = {
      id: 'b',
      clientId: 'y',
      categoryId: 'medical_aid',
      providerName: 'Acme',
      data: { ma_inception: date, ma_1: 'M2' },
    };
    const rows = collectPolicyRenewals(
      [null, [null, {}, custom, { ...custom, archived: true }], [medical]],
      schemas,
    );
    expect(rows).toEqual([
      {
        clientId: 'x',
        policyId: 'a',
        providerName: 'Unknown Provider',
        categoryId: 'custom',
        categoryLabel: 'custom',
        policyNumber: 'R1',
        inceptionDate: date,
        inceptionFieldName: 'Cover Start Date',
      },
      {
        clientId: 'y',
        policyId: 'b',
        providerName: 'Acme',
        categoryId: 'medical_aid',
        categoryLabel: 'Medical Aid',
        policyNumber: 'M2',
        inceptionDate: date,
        inceptionFieldName: 'Date of Inception',
      },
    ]);
    const data = { date, commence: '2022-03-04', number: 'P1', ref: 'R1' };
    expect(collectPolicyRenewals([[{ ...custom, data }]], schemas)).toMatchObject([
      { inceptionFieldName: 'Issued', inceptionDate: date, policyNumber: 'P1' },
    ]);
    const invalid = [
      { ...custom, data: { date: 'bad' } },
      { ...custom, data: {} },
      { ...custom, categoryId: 'missing' },
    ];
    expect(collectPolicyRenewals([invalid], schemas)).toEqual([]);
  });

  it('gives the calendar a day it can read when the date was written out in words', () => {
    const policy = { categoryId: 'medical_aid', data: { ma_inception: '15 Mar 2010' } };
    expect(collectPolicyRenewals([[policy]], [])).toMatchObject([{ inceptionDate: '2010-03-15' }]);
  });

  it('honours overrides and limits anniversary fields to retirement plans', () => {
    const fields = [{ id: 'when', name: 'Anniversary Date' }];
    const schemas = ['retirement_pre', 'risk_planning'].map((categoryId) => ({
      categoryId,
      fields,
    }));
    const policies = schemas.map(({ categoryId }) => ({
      categoryId,
      data: { when: date, rp_inception: date },
    }));
    expect(collectPolicyRenewals([policies], schemas)).toMatchObject([
      { categoryLabel: 'Pre-Retirement', inceptionDate: date, policyNumber: '' },
    ]);
  });

  it.each([
    ['2020-02-29', '2023-02-27', '2023-02-28', 1],
    ['2020-02-29', '2024-02-29', '2024-02-29', 0],
    ['2018-12-31', '2024-01-01', '2024-12-31', 365],
    ['2018-01-01', '2023-12-31', '2024-01-01', 1],
    ['2024-06-01', '2024-05-31', '2025-06-01', 366],
  ] as const)('next anniversary of %s on %s', (start, today, date, daysUntil) => {
    expect(nextAnniversary(start, new Date(today + 'T23:59:00Z'))).toEqual({ date, daysUntil });
  });

  it('does not schedule invalid dates', () => {
    expect(nextAnniversary('not-a-date')).toBeNull();
  });
});
