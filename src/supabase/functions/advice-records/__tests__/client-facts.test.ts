// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { PolicySummaryInput } from '../../reports/policy-summary-model.ts';
import { personFromFile, personNow } from '../client-facts.ts';

const NOW = new Date('2027-01-04T08:00:00Z');
const file = {
  firstName: 'Cedar',
  lastName: 'Example',
  idNumber: '8001015009087',
  dateOfBirth: '1980-01-01',
  email: 'cedar@example.invalid',
  phoneNumber: '082 000 0000',
  residentialAddressLine1: '1 Made-Up Street',
  residentialCity: 'Centurion',
  residentialPostalCode: '0157',
  maritalStatus: 'married',
  employmentStatus: 'employed',
  employers: [
    { jobTitle: 'Clerk', employerName: 'Before' },
    { jobTitle: 'Engineer', employerName: 'Made-Up Works', isPrimary: true },
  ],
  grossMonthlyIncome: '85 000',
  netMonthlyIncome: 0,
  familyMembers: [
    { relationship: 'child', dateOfBirth: '2017-06-01', isFinanciallyDependent: true },
    { relationship: 'child', dateOfBirth: '2000-06-01', isFinanciallyDependent: false },
  ],
  assets: [{ value: 1500000 }, { value: '250000' }],
  liabilities: [{ outstandingBalance: 900000 }],
};
const read = (over: object = {}, policies: PolicySummaryInput | null = null) =>
  personFromFile('cedar', { ...file, ...over }, policies, NOW);
const fact = (label: string, from = read()) =>
  from.facts.find((line) => line.label === label)?.value;

describe('the client in a Record of Advice', () => {
  it('reads their situation from the file', () => {
    expect(fact('Age')).toBe('47');
    expect(fact('Work')).toContain('Engineer, Made-Up Works');
    expect(fact('Dependants')).toMatch(/, 9$/);
    expect(fact('Income before tax')).toMatch(/^R85,000\S* a month$/);
    expect(fact('Assets')).toMatch(/^R1,750,000/);
    expect(read().identity.map(({ label }) => label)).toEqual([
      ...['ID number', 'Email', 'Cellphone', 'Address'],
    ]);
  });

  it('leaves what nobody filled in as a line without a value, also an income of 0', () => {
    expect(fact('Income after tax')).toBe('');
    const empty = personFromFile('cedar', {}, null, NOW);
    expect(empty.facts.map(({ value }) => value)).toEqual(empty.facts.map(() => ''));
    expect(empty).toMatchObject({ name: 'Client', identity: [], products: [] });
  });

  it('lists what they have on the policy register', () => {
    const policies: PolicySummaryInput = {
      client: { name: 'Cedar Example', clientNumber: '', email: '', adviserName: '' },
      fieldsByCategory: {},
      policies: [{ id: 'a', categoryId: 'risk_planning', providerName: 'Old Oak Life', data: {} }],
      riskNeeds: null,
      asAt: '2027-01-04',
    };
    const [product] = read({}, policies).products;
    expect(product.product).toContain('Old Oak Life');
    expect(product.value).toBe('');
  });

  it('keeps the adviser’s facts and fills in only what the file has since learnt', () => {
    const kept = {
      ...read(),
      facts: [
        { label: 'Age', value: '46, turning 47' },
        { label: 'Work', value: '' },
        { label: 'Health', value: 'Good' },
      ],
    };
    const now = personNow(kept, read({ lastName: 'Renamed' }));
    expect(now.name).toBe('Cedar Renamed');
    expect(now.facts[0].value).toBe('46, turning 47');
    expect(now.facts[1].value).toContain('Engineer');
    expect(now.facts).toHaveLength(3);
  });
});
