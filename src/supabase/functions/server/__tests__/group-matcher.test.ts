import { expect, it } from 'vitest';
import {
  type MatcherClient,
  clientMatchesFilters,
  recalculateGroupMembership,
  recalculateSingleGroupMembership,
} from '../group-matcher.ts';

const client = {
  id: 'c1',
  gender: 'Female',
  country: 'South Africa',
  maritalStatus: 'Single',
  employmentStatus: 'Employed',
  occupations: ['Teacher'],
};

it.each([
  ['gender', 'genderFilters'],
  ['country', 'countryFilters'],
  ['maritalStatus', 'maritalStatusFilters'],
  ['employmentStatus', 'employmentStatusFilters'],
] as const)(
  'matches %s case-insensitively and excludes absent or unrelated values',
  (field, filter) => {
    const rules = { [filter]: ['alternative', client[field].toUpperCase()] };
    expect(clientMatchesFilters(client, rules)).toBe(true);
    expect(clientMatchesFilters({ ...client, [field]: 'Other' }, rules)).toBe(false);
    expect(clientMatchesFilters({ id: 'unknown' }, rules)).toBe(false);
  },
);

it.each([
  // What the rule says, and how the same answer stands in a client's record.
  ['genderFilters', 'Male', 'gender', 'male'],
  ['maritalStatusFilters', 'Life Partner', 'maritalStatus', 'life-partner'],
  // Chosen before the list was drawn from the forms.
  ['maritalStatusFilters', 'Common Law', 'maritalStatus', 'Life Partner'],
  ['employmentStatusFilters', 'Self-Employed', 'employmentStatus', 'self_employed'],
  ['employmentStatusFilters', 'Contract Worker', 'employmentStatus', 'contract'],
  ['countryFilters', 'South Africa', 'country', 'South African'],
  ['countryFilters', 'United Kingdom', 'country', 'British'],
])('takes %s "%s" for a client whose %s is "%s"', (rule, choice, field, recorded) => {
  expect(clientMatchesFilters({ ...client, [field]: recorded }, { [rule]: [choice] })).toBe(true);
});

it.each([
  ['Engineer', 'Senior Software Engineer', true],
  ['Engineer', 'Engineering student', false],
  ['IT Professional', 'IT professional', true],
  ['Manager', 'manager: sales', true],
  ['Artist/Creative', 'Creative director', true],
  ['Artist/Creative', 'Make-up artist', true],
  ['Artist/Creative', 'Art teacher', false],
])('looks for the occupation "%s" among the words of "%s"', (occupation, title, found) => {
  const rules = { occupationFilters: [occupation] };
  expect(clientMatchesFilters({ id: 'c', occupations: [title] }, rules)).toBe(found);
  expect(clientMatchesFilters({ id: 'c', occupations: ['Farmer', title] }, rules)).toBe(found);
  expect(clientMatchesFilters({ id: 'c', occupations: [] }, rules)).toBe(false);
  expect(clientMatchesFilters({ id: 'c' }, rules)).toBe(false);
});

it.each([
  ['netWorth', 'netWorthFilters'],
  ['age', 'ageFilters'],
  ['income', 'incomeFilters'],
  ['dependants', 'dependantCountFilters'],
  ['retirementAge', 'retirementAgeFilters'],
])(
  'accepts either inclusive %s range without treating a missing value as zero',
  (field, filter) => {
    const matches = (value?: number) =>
      clientMatchesFilters({ ...client, [field]: value }, { [filter]: [{ max: 0 }, { min: 2 }] });
    expect(matches()).toBe(false);
    expect(matches(0)).toBe(true);
    expect(matches(1)).toBe(false);
    expect(matches(2)).toBe(true);
  },
);

it('requires the provider and type to match on a single product', () => {
  const productFilters = [
    { provider: 'summit', type: 'annuity' },
    { provider: 'Horizon', type: 'Pension' },
  ];
  const split = [
    { provider: 'Summit', type: 'Pension' },
    { provider: 'Horizon', type: 'Annuity' },
  ];
  const matches = (products?: MatcherClient['products']) =>
    clientMatchesFilters({ ...client, products }, { productFilters });
  expect(matches()).toBe(false);
  expect(matches([])).toBe(false);
  expect(matches([...split, { provider: 'Summit' }, { type: 'Pension' }])).toBe(false);
  expect(matches([...split, { provider: 'HORIZON', type: 'pension' }])).toBe(true);
});

it('takes a row that was left blank for no rule at all', () => {
  const summit = { ...client, age: 70, products: [{ provider: 'Summit', type: 'Annuity' }] };
  expect(clientMatchesFilters(summit, { ageFilters: [{}] })).toBe(false);
  expect(clientMatchesFilters(summit, { ageFilters: [{ max: 40 }, {}] })).toBe(false);
  expect(clientMatchesFilters(summit, { ageFilters: [{ min: 60 }, {}] })).toBe(true);
  const other = { productFilters: [{ provider: 'Horizon' }, {}] };
  expect(clientMatchesFilters(summit, other)).toBe(false);
});

it('refreshes only dynamic lists, counts external members and requires all categories to match', () => {
  const manual = {
    id: 'm',
    name: 'Manual',
    filterConfig: { ageFilters: [] },
    clientIds: ['original'],
  };
  const dynamic = {
    ...manual,
    id: 'd',
    name: 'Local retirees',
    filterConfig: {
      retirementAgeFilters: [{ min: 60 }],
      countryFilters: ['South Africa'],
    },
    externalContacts: [{ email: 'subscriber@example.test' }],
  };
  const clients = [
    { ...client, retirementAge: 60 },
    { ...client, id: 'young', retirementAge: 50 },
    { id: 'abroad', country: 'Canada', retirementAge: 65 },
  ];
  const [unchanged, updated] = recalculateGroupMembership([manual, dynamic], clients);
  expect(unchanged).toEqual(manual);
  const membership = { clientIds: ['c1'], clientCount: 2 };
  expect(updated).toMatchObject(membership);
  expect(recalculateSingleGroupMembership(dynamic, clients)).toMatchObject(membership);
  expect(recalculateSingleGroupMembership(manual, clients)).toEqual(manual);
  expect(dynamic.clientIds).toEqual(['original']);
});
