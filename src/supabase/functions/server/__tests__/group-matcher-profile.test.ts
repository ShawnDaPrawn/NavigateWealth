/**
 * What a client's record says about the things a group's rules ask for. The
 * rules on net worth, dependants, retirement age and occupation used to read
 * fields that no screen writes, so they matched nobody.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);

import { matcherAnswers } from '../group-matcher-profile.ts';
import { clientMatchesFilters } from '../group-matcher.ts';

const TODAY = new Date('2026-12-27');
const read = (profile: Record<string, unknown>) => matcherAnswers(profile, TODAY);

describe('what a client group asks of a record', () => {
  it('reads a record that the profile editors wrote', () => {
    expect(
      read({
        gender: 'female',
        nationality: 'South African',
        maritalStatus: 'life-partner',
        dateOfBirth: '1980-12-28',
        employmentStatus: 'employed',
        employers: [{ jobTitle: 'Head of Department' }, { jobTitle: 'Teacher' }, { jobTitle: '' }],
        grossMonthlyIncome: 52000,
        netMonthlyIncome: 38000,
        assets: [{ value: 1500000 }, { value: '250 000' }, null],
        liabilities: [{ outstandingBalance: 900000 }],
        familyMembers: [
          { relationship: 'spouse' },
          { relationship: 'Child', dateOfBirth: '2015-03-01' },
          { relationship: 'child', dateOfBirth: '1999-03-01' },
          { relationship: 'parent', isFinanciallyDependent: true },
        ],
        planningProfile: { plannedRetirementAge: 63 },
      }),
    ).toEqual({
      gender: 'female',
      country: 'South African',
      maritalStatus: 'life-partner',
      employmentStatus: 'employed',
      occupations: ['Head of Department', 'Teacher', 'employed'],
      age: 45,
      income: 52000,
      netWorth: 850000,
      dependants: 2,
      retirementAge: 63,
    });
  });

  it('reads the answers of a sign-up or an import, which stand one level lower', () => {
    const personalInformation = {
      gender: 'Male',
      nationality: 'South Africa',
      maritalStatus: 'Married',
      dateOfBirth: '1990-01-01',
      grossIncome: '35 000',
    };
    expect(read({ personalInformation })).toMatchObject({
      gender: 'Male',
      country: 'South Africa',
      maritalStatus: 'Married',
      age: 36,
      income: 35000,
    });
    // What an editor wrote since then counts.
    expect(read({ personalInformation, maritalStatus: 'divorced' })).toMatchObject({
      maritalStatus: 'divorced',
    });
  });

  it('does not take what is not on record for nought', () => {
    const empty = {
      dateOfBirth: '',
      grossIncome: 0,
      assets: [],
      liabilities: [],
      familyMembers: [],
      employers: [],
      planningProfile: { plannedRetirementAge: 0 },
    };
    for (const profile of [{}, empty, { dateOfBirth: 'unknown', assets: null }]) {
      const client = { id: 'c', ...read(profile) };
      expect(client).toMatchObject({ netWorth: undefined, dependants: undefined });
      for (const rule of [
        'netWorthFilters',
        'ageFilters',
        'incomeFilters',
        'dependantCountFilters',
        'retirementAgeFilters',
      ]) {
        expect(clientMatchesFilters(client, { [rule]: [{ max: 1000 }] })).toBe(false);
      }
    }
  });

  it('knows a net worth below nought, and a family without anybody to support', () => {
    expect(read({ liabilities: [{ outstandingBalance: 40000 }] }).netWorth).toBe(-40000);
    expect(read({ assets: [{ value: 0 }] }).netWorth).toBe(0);
    expect(read({ familyMembers: [{ relationship: 'spouse' }] }).dependants).toBe(0);
  });

  it('takes the net income where no gross income is on record', () => {
    expect(read({ grossMonthlyIncome: 0, netMonthlyIncome: 21000 }).income).toBe(21000);
    expect(read({ personalInformation: { netIncome: 18000 } }).income).toBe(18000);
  });

  it('finds the work of the self-employed, and who has retired', () => {
    const plumber = read({
      employmentStatus: 'self-employed',
      selfEmployedIndustry: 'Construction',
      selfEmployedDescription: 'Plumber and tradesperson',
    });
    const rule = (occupation: string) => ({ occupationFilters: [occupation] });
    expect(clientMatchesFilters({ id: 'c', ...plumber }, rule('Tradesperson'))).toBe(true);
    expect(clientMatchesFilters({ id: 'c', ...plumber }, rule('Retired'))).toBe(false);
    const retired = read({ employmentStatus: 'Retired' });
    expect(clientMatchesFilters({ id: 'c', ...retired }, rule('Retired'))).toBe(true);
  });
});
