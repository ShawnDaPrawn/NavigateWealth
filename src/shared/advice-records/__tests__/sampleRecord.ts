/** A made-up record for two made-up clients: a replacement and a new investment. */
import { ADVICE_CONTRACTS } from '../contracts/index.ts';
import {
  emptyOverview,
  topicsFor,
  type AdviceRecord,
  type AdviceRecordContent,
  type RecordPerson,
} from '../record.ts';

export const contractById = (id: string) => {
  const contract = ADVICE_CONTRACTS.find((item) => item.id === id);
  if (!contract) throw new Error(`No contract ${id}`);
  return contract;
};

export const person = (over: Partial<RecordPerson> = {}): RecordPerson => ({
  clientId: 'client-cedar',
  name: 'Cedar Example',
  firstName: 'Cedar',
  identity: [
    { label: 'ID number', value: '8001015009087' },
    { label: 'Email', value: 'cedar@example.invalid' },
    { label: 'Cellphone', value: '082 000 0000' },
    { label: 'Address', value: '1 Made-Up Street, Centurion, Gauteng, 0157' },
  ],
  facts: [
    { label: 'Age', value: '46' },
    { label: 'Marital status', value: 'Married, out of community with accrual' },
    { label: 'Dependants', value: 'Two children, 9 and 12' },
    { label: 'Work', value: 'Engineer, Made-Up Works' },
    { label: 'Income before tax', value: 'R85,000 a month' },
    { label: 'Income after tax', value: 'R58,400 a month' },
  ],
  products: [
    {
      type: 'Risk planning',
      product: 'Old Oak Life, Life Plan',
      number: 'OL-112233',
      value: 'R2,500,000 life',
      premium: 'R1,480.00',
    },
  ],
  ...over,
});

/** A record nobody has written anything in yet. */
export const untouched = (
  ids: string[] = ['life-cover'],
  people = [person()],
): AdviceRecordContent => ({
  people,
  adviser: {
    userId: 'adviser-1',
    name: 'Avery Adviser',
    jobTitle: 'Financial adviser',
    email: 'adviser@example.invalid',
  },
  overview: emptyOverview(),
  topics: topicsFor(ids.map(contractById)),
  decision: { kind: 'open', note: '' },
  notes: '',
  toCheck: [],
});

export function sampleContent(): AdviceRecordContent {
  const content = untouched(
    ['risk-replacement', 'tax-free-investment'],
    [
      person(),
      person({
        clientId: 'client-maple',
        name: 'Maple Example',
        firstName: 'Maple',
        facts: [
          { label: 'Age', value: '44' },
          { label: 'Work', value: 'Teacher, Made-Up School' },
          { label: 'Income before tax', value: '' },
        ],
        products: [],
      }),
    ],
  );
  content.overview = {
    request:
      'You asked us to check whether your life cover is still enough and good value, and how to start saving for the children’s studies. You did not ask us to look at your medical aid or your wills, so this record does not cover them.',
    summary:
      'Your life cover falls short by about R1.9 million and your present policy has become expensive for what it gives. We advise a new policy with more cover at a lower premium. We also advise a tax-free investment of R1,500 a month each for the children’s studies.',
    circumstances:
      'You are both employed, with two children at school and a home loan of R1.4 million. You keep about three months of expenses in a savings account.',
    objectives: [
      'Settle the home loan and replace Cedar’s income for the family if Cedar dies or is disabled.',
      'Pay for both children’s studies, from 2032 and 2035.',
    ],
    riskProfile: 'Moderate, from the questionnaire that both of you completed on 4 December 2026.',
    limits: '',
    nextSteps: [
      'Sign this record and the two applications.',
      'Cedar goes for the insurer’s blood test.',
      'We cancel the old policy only once the new insurer has accepted Cedar in writing.',
    ],
  };
  const [cover, savings] = content.topics;
  Object.assign(cover, {
    answers: {
      why: 'The premium has risen by 11% a year and the cover has stayed the same. We raised it at your yearly review.',
      existing:
        'Old Oak Life, Life Plan, started March 2014: R2,500,000 life cover at R1,480 a month.',
      need: 'R4,400,000 life cover: R1,400,000 for the home loan and R3,000,000 to replace income for 12 years.',
      health: 'Non-smoker. Blood pressure medicine since 2021, well controlled.',
      timing:
        'New cover starts on acceptance, expected in February 2027. The old policy is cancelled after that.',
    },
    need: 'If you die, the family needs about R4.4 million to settle the home loan and keep its standard of living for 12 years. You have R2.5 million, so R1.9 million is missing.',
    recommendation:
      'Replace the Old Oak Life policy with a New Elm Life policy for Cedar: R4,400,000 life cover at R1,312 a month.\nKeep the old policy in force until New Elm Life has accepted Cedar in writing.',
    terms: [
      { label: 'Provider and product', value: 'New Elm Life, Protector' },
      { label: 'Cover', value: 'R4,400,000, for life' },
      { label: 'Premium', value: 'R1,312 a month' },
      { label: 'Owner and beneficiary', value: 'Cedar; Maple is the beneficiary' },
    ],
    reasons: [
      'It closes the shortfall of R1.9 million in full.',
      'It costs R168 a month less than you pay now, for R1.9 million more cover.',
      'The premium rises by a fixed 5% a year, where the present one has risen by 11%.',
    ],
    options: [
      {
        name: 'New Elm Life, Protector',
        detail: 'R4,400,000 for life, premium up 5% a year',
        cost: 'R1,312 a month',
        outcome: 'Recommended: lowest cost over 20 years.',
      },
      {
        name: 'Increase the Old Oak Life policy',
        detail: 'R1,900,000 more on the same terms',
        cost: 'R2,655 a month',
        outcome: 'Not chosen: twice the price, and it keeps rising by about 11% a year.',
      },
    ],
    risks: [
      'The insurer may load the premium because of the blood pressure medicine. If it does, we compare again before you go ahead.',
      'You lose the cash-back of about R9,000 that the old policy would have paid in March 2029.',
    ],
  });
  const old: Record<string, [string, string]> = {
    'Insurer and product': ['Old Oak Life, Life Plan', 'New Elm Life, Protector'],
    'Life cover': ['R2,500,000', 'R4,400,000'],
    'Premium today': ['R1,480 a month', 'R1,312 a month'],
    'How the premium increases': ['By age, about 11% a year', '5% a year'],
    'Age and health the price is based on': [
      '33, non-smoker',
      '46, non-smoker, blood pressure medicine',
    ],
    'Cash-back, bonuses or guarantees': ['About R9,000 in March 2029', 'None'],
    'Fees or penalties on ending it': ['None', 'None in the first two years'],
  };
  cover.comparison = cover.comparison
    .filter(({ feature }) => !/Disability|Severe|Income protection/.test(feature))
    .map((row) => ({
      feature: row.feature,
      current: old[row.feature]?.[0] ?? '',
      proposed: old[row.feature]?.[1] ?? '',
    }));
  const coverCosts: Record<string, string> = {
    Premium: 'R1,312 a month',
    'How the premium increases': '5% a year',
    'Policy fee': 'Included in the premium',
    'Commission to Navigate Wealth':
      'R13,380 in the first year and R4,460 in the second, paid by the insurer',
    'Advice fee': 'None',
  };
  cover.costs = cover.costs.map(({ item }) => ({ item, amount: coverCosts[item] ?? '' }));
  Object.assign(savings, {
    answers: {
      amount: 'R1,500 a month each',
      used: 'Nothing used so far, this year or before.',
      goal: 'Studies for two children.',
      term: 'First money needed in January 2032.',
      risk: 'Moderate.',
      funds: 'Made-Up Balanced Fund, 100%.',
      owner: 'One investment in each of your names.',
    },
    need: 'Three years of study for two children cost about R900,000 in today’s money.',
    recommendation:
      'Each of you opens a tax-free investment with Birch Platform and invests R1,500 a month in the Made-Up Balanced Fund.',
    terms: [
      { label: 'Provider and product', value: 'Birch Platform, Tax-free investment' },
      { label: 'Amount', value: 'R1,500 a month each, R36,000 a year together' },
    ],
    reasons: [
      'All growth is free of tax, and you stay well within the yearly limit.',
      'A balanced fund fits a term of five to eleven years and your moderate risk profile.',
    ],
    options: [
      {
        name: 'Birch Platform, Tax-free investment',
        detail: 'Growth free of tax, no fixed term',
        cost: 'EAC 1.42% a year',
        outcome: 'Recommended.',
      },
      {
        name: 'Education policy',
        detail: 'Ten-year policy with a bonus',
        cost: 'EAC 3.10% a year',
        outcome: 'Not chosen: dearer, and the money is tied up.',
      },
    ],
    risks: ['The investment can be worth less than you paid in when the first studies start.'],
    costs: savings.costs.map(({ item }) => ({
      item,
      amount:
        item === 'Effective annual cost (EAC)'
          ? '1.42% a year'
          : item === 'Ongoing advice fee'
            ? '0.50% a year'
            : item === 'Initial advice fee'
              ? 'None'
              : '',
    })),
  });
  return content;
}

export const sampleRecord = (over: Partial<AdviceRecord> = {}): AdviceRecord => {
  const content = over.content ?? sampleContent();
  return {
    id: '00000000-0000-4000-8000-000000000012',
    number: 12,
    version: 1,
    status: 'draft',
    clientId: content.people[0].clientId,
    secondClientId: content.people[1]?.clientId ?? null,
    clientNames: content.people.map(({ name }) => name),
    adviserName: content.adviser.name,
    topics: content.topics.map(({ contract }) => contract.title),
    updatedAt: '2027-01-04T08:00:00.000Z',
    finalisedAt: null,
    revision: 1,
    createdAt: '2027-01-04T08:00:00.000Z',
    ...over,
    content,
  };
};
