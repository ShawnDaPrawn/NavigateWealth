/** Cross-check the book's measures and the narrower screens used in client conversations. */
import { describe, expect, it } from 'vitest';
import { buildBookFact, totalsOf, type BookPerson } from '../book-insights-core.ts';
import { findOpportunities, opportunitiesFor } from '../book-opportunities-core.ts';
import { DEFAULT_SCHEMAS } from '../default-schemas.ts';
import type { KvPolicy, SchemaField } from '../integrations-types.ts';

const now = new Date('2026-12-24T10:00:00Z');
const fields = new Map(
  Object.entries(DEFAULT_SCHEMAS).map(([key, schema]) => [
    key,
    (schema as { fields: SchemaField[] }).fields,
  ]),
);
const person: BookPerson = {
  id: 'one',
  applicationStatus: 'approved',
  profile: {
    dateOfBirth: '1986-12-24',
    grossMonthlyIncome: 50_000,
    employmentStatus: 'Employed',
  },
};
const policy = (categoryId: string, data: Record<string, unknown>, archived = false) =>
  ({ categoryId, data, archived }) as KvPolicy;
const fact = (policies: KvPolicy[], client = person, schemas = fields) =>
  buildBookFact(client, policies, schemas, { now });
const ids = (policies: KvPolicy[], client = person) =>
  opportunitiesFor(fact(policies, client)).map((o) => o.id);

describe('open applications', () => {
  it.each(['none', 'not_started', 'no_application', 'unknown', 'invited', 'declined', 'withdrawn'])(
    'does not call %s an open application',
    (applicationStatus) => {
      expect(ids([], { id: 'new', accountStatus: 'no_application', applicationStatus })).toEqual(
        [],
      );
    },
  );
  it.each(['draft', 'in_progress', 'incomplete', 'submitted', 'pending'])(
    'counts the application at %s even if the account still says no application',
    (applicationStatus) => {
      expect(ids([], { id: 'new', accountStatus: 'no_application', applicationStatus })).toEqual([
        'applicants-waiting',
      ]);
    },
  );
  it('supports records where only the account has an application state', () => {
    expect(ids([], { id: 'older', accountStatus: 'submitted_for_review' })).toEqual([
      'applicants-waiting',
    ]);
  });
});

describe('retirement on the book', () => {
  it('distinguishes missing valuations from missing funds and ignores archived policies', () => {
    const pension = policy('employee_benefits_retirement', {
      eb_ret_3: 'Pension Fund',
      eb_ret_5: 1000,
      eb_ret_6: 2000,
    });
    const risk = policy('employee_benefits_risk', { eb_risk_4: 100_000 });
    expect(fact([pension]).measures).toMatchObject({
      monthlyContributions: 3000,
      retirementAssets: 0,
    });
    expect(ids([risk, pension])).not.toContain('no-retirement-savings');
    expect(ids([risk, policy('retirement_pre', { ret_pre_6: 1500 })])).not.toContain(
      'no-retirement-savings',
    );
    expect(ids([risk, { ...pension, archived: true }])).toContain('no-retirement-savings');
  });
  it('records a provident fund under its configured valuation field', () => {
    const custom = new Map(fields);
    custom.set('employee_benefits_retirement', [
      { id: 'capital', keyId: 'eb_provident_fund_value' } as SchemaField,
    ]);
    const row = fact(
      [policy('employee_benefits_retirement', { capital: 300_000 })],
      person,
      custom,
    );
    expect(row.measures.retirementAssets).toBe(300_000);
  });
  it('uses the Johannesburg birthday at midnight, including a year boundary', () => {
    const client = { ...person, profile: { dateOfBirth: '1962-01-01' } };
    const policies = [policy('retirement_pre', { ret_pre_3: 500_000 })];
    const screen = (time: string) =>
      buildBookFact(client, policies, fields, { now: new Date(time) });
    const earlier = screen('2026-12-31T21:59:59Z');
    const birthday = screen('2026-12-31T22:00:00Z');
    expect(earlier.age).toBe(64);
    expect(opportunitiesFor(earlier).map((o) => o.id)).toContain('approaching-retirement');
    expect(birthday.age).toBe(65);
    expect(birthday.dimensions.ageBand).toBe('65 and over');
    expect(opportunitiesFor(birthday).map((o) => o.id)).not.toContain('approaching-retirement');
  });
});

describe('the money available to the family', () => {
  it('keeps business cover in the book but excludes it from personal shortfall checks', () => {
    const personal = policy('risk_planning', { rp_2: 500000, rp_6: 450 });
    const business = policy('risk_planning', {
      rp_purpose: 'Key person',
      rp_2: 4_000_000,
      rp_4: 500000,
      rp_5: 10000,
      rp_6: 2000,
    });
    const row = fact([personal, business]);
    expect(row.measures).toMatchObject({ lifeCover: 4500000, monthlyPremiums: 2450 });
    expect(findOpportunities([row]).find((o) => o.id === 'life-cover-below-income')?.size).toBe(
      2500000,
    );
    expect(ids([business])).toContain('no-life-cover');
    expect(ids([business])).toContain('no-income-protection');
    const group = policy('employee_benefits_risk', { eb_risk_4: 3000000, eb_risk_6: 30000 });
    expect(ids([business, group])).not.toContain('no-life-cover');
    expect(ids([business, group])).not.toContain('no-income-protection');
  });
  it('respects the configured purpose even if an old field says personal', () => {
    const custom = new Map(fields);
    custom.set('risk_planning', [
      { id: 'why', name: 'Purpose' },
      { id: 'life', keyId: 'risk_life_cover' },
    ] as SchemaField[]);
    const row = fact(
      [policy('risk_planning', { rp_purpose: 'Personal', why: 'Buy and sell', life: 1000000 })],
      person,
      custom,
    );
    expect(opportunitiesFor(row).map((o) => o.id)).toContain('no-life-cover');
  });
  it('leaves investment capital intact and counts only recurring contributions', () => {
    const row = fact([
      policy('investments_voluntary', { inv_vol_3: 100_000, inv_vol_6: 100_000 }),
      policy('investments_voluntary', { inv_vol_3: 100_000, inv_vol_6: 1000 }),
      policy('investments', { inv_3: 45_000, inv_6: 50_000 }),
      policy('investments', { inv_6: 300 }),
    ]);
    expect(totalsOf([row]).measures).toMatchObject({
      monthlyContributions: 1300,
      investmentAssets: 245000,
    });
  });
});
