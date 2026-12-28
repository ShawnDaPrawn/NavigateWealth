/**
 * What the office reads of each quote form.
 *
 * Every quote below is built by the code that sends it, then stored as the database stores
 * it, which does not keep the order of an object's fields. So a question that is added to a
 * form and not to `src/shared/quotes/quoteDetails.ts` shows up here, at the end of its group.
 */
import { expect, it } from 'vitest';
import {
  benefitsProductDetails,
  investmentProductDetails,
  medicalProductDetails,
  retirementProductDetails,
  riskProductDetails,
  taxProductDetails,
} from '../sections/ProductQuoteModel';
import { quoteSections } from '../../shared/quotes/quoteDetails';

/** `jsonb` sorts the fields of an object by the length of their name, then by the name. */
function stored(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stored);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, one]) => one !== undefined)
      .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
      .map(([key, one]) => [key, stored(one)]),
  );
}
const read = (quote: unknown) =>
  quoteSections(stored(quote)).map(({ title, rows }) => [
    title,
    ...rows.map(({ label, value }) => `${label}: ${value}`),
  ]);

const raContribution = {
  contribution_type: 'both',
  monthly_amount: '5,000',
  monthly_adviser_assist: false,
  lump_sum_amount: '',
  lump_sum_adviser_assist: true,
};
const preservation = {
  is_transferring: true,
  transfer_amount: '850,000',
  transfer_not_sure: false,
};
const notSure = {
  currently_employed: true,
  leaving_employer_fund: false,
  want_monthly_contributions: 'not_sure',
};
const timeline = {
  current_age: '41',
  planned_retirement_age: '65',
  member_of_retirement_fund: true,
  fund_details: 'A pension fund at work',
};
const savings = {
  income_gross_monthly: '45,000',
  income_net_monthly: '33,500.50',
  current_retirement_savings: '1,200,000',
  tax_bracket: '31_39',
};
const retirement = (product: string, preserved = preservation) =>
  retirementProductDetails(product, raContribution, preserved, notSure, timeline, savings);

const cover = (amount: string, adviser_assist = false) => ({
  selected: true,
  amount,
  adviser_assist,
});

it.each<[string, unknown, string[][]]>([
  [
    'risk cover',
    riskProductDetails(
      {
        life_cover: cover('2,000,000'),
        lump_sum_disability: cover('', true),
        severe_illness: { selected: false, amount: '750,000', adviser_assist: false },
        income_protection: cover('25,000'),
      },
      {
        occupation: 'Teacher',
        income_gross_monthly: '45,000',
        income_net_monthly: '33,500',
        smoker_status: 'non-smoker',
        highest_qualification: 'honours',
        marital_status: 'life-partner',
        spouse_income_monthly: '0',
      },
      { has_conditions: true, selected_conditions: ['Asthma'], free_text: 'Only in winter' },
    ),
    [
      [
        'Cover',
        'Life Cover: R2,000,000',
        'Lump Sum Disability: Adviser assistance requested',
        'Income Protection: R25,000 /month',
      ],
      [
        'Personal details',
        'Occupation: Teacher',
        'Smoker status: Non-smoker',
        'Gross monthly income: R45,000',
        'Net monthly income: R33,500',
        'Highest qualification: Honours Degree',
        'Marital status: Life Partner',
        'Partner’s monthly income: R0',
      ],
      [
        'Health',
        'Chronic conditions: Yes',
        'Conditions: Asthma',
        'More about them: Only in winter',
      ],
    ],
  ],
  [
    'a family’s medical aid',
    medicalProductDetails(
      {
        membership_type: 'family',
        main: { dob: '1985-04-07', age: '' },
        spouse: { dob: '', age: '38' },
        children: [
          { dob: '2018-12-01', age: '' },
          { dob: '', age: '0' },
        ],
      },
      {
        cover_type: 'not_sure',
        network: 'open_access',
        budget_band: '8500_plus',
        province: 'Limpopo',
      },
      {
        current_status: 'not_currently_on',
        current_scheme: '',
        current_plan: '',
        current_tenure_band: '',
        time_without_sa_medical_aid: '1_3_years',
        lpj_time_off_since_35: 'not_sure',
      },
      {
        has_chronic_conditions: true,
        selected_conditions: ['Diabetes', 'Asthma'],
        applies_to_members: ['Spouse', 'Child 1'],
        notes: '',
      },
      41,
    ),
    [
      [
        'Members',
        'Membership: Family (adults + children)',
        'Main member: 07 Apr 1985',
        'Spouse or partner: Age 38',
        'Child 1: 01 Dec 2018',
        'Child 2: Age 0',
      ],
      [
        'Preferences',
        'Cover type: Not sure — adviser assistance',
        'Network: Any hospital/doctor (open access)',
        'Monthly budget: R8,500+',
        'Province: Limpopo',
      ],
      [
        'Medical aid history',
        'Current cover: I am not currently on a South African medical aid',
        'Time without a medical aid: 1–3 years',
        'Time off since age 35 (LPJ): Not sure',
      ],
      [
        'Health',
        'Chronic conditions: Yes',
        'Conditions: Diabetes, Asthma',
        'Applies to: Spouse, Child 1',
      ],
    ],
  ],
  [
    'investments',
    investmentProductDetails(
      ['tfsa', 'endowment', 'unit_trust', 'not_sure'],
      {
        unit_trust: {
          contribution_type: 'both',
          lump_sum_amount: '100,000',
          lump_sum_adviser_assist: false,
          monthly_amount: '',
          monthly_adviser_assist: true,
        },
        tfsa: {
          contribution_type: 'monthly',
          lump_sum_amount: '',
          lump_sum_adviser_assist: false,
          monthly_amount: '3,000',
          monthly_adviser_assist: false,
        },
        endowment: {
          contribution_type: 'not_sure',
          lump_sum_amount: '',
          lump_sum_adviser_assist: false,
          monthly_amount: '',
          monthly_adviser_assist: false,
        },
      },
      {
        primary_objective: 'education_funding',
        time_horizon: '5_10_years',
        risk_comfort: 'not_sure',
      },
      {
        income_gross_monthly: '45,000',
        income_net_monthly: '33,500',
        // Free text: "e.g. Unit trust with Allan Gray", so it is no amount.
        existing_investments: '45000',
        has_retirement_annuity: false,
        tax_bracket: '',
      },
    ),
    [
      [
        'Request',
        'Types: Tax-Free Savings Account (TFSA), Endowment, Unit Trust, Not sure — require adviser assistance',
      ],
      [
        'Contributions',
        'Unit Trust: Lump sum: R100,000 · Monthly: Adviser assistance requested',
        'Tax-Free Savings Account (TFSA): Monthly: R3,000 /month',
        'Endowment: Not sure — adviser assistance',
      ],
      [
        'Objective',
        'Primary objective: Education funding',
        'Time horizon: 5–10 years',
        'Risk comfort: Not sure — require adviser guidance',
      ],
      [
        'Finances',
        'Gross monthly income: R45,000',
        'Net monthly income: R33,500',
        'Existing investments: 45000',
        'Has a retirement annuity: No',
      ],
    ],
  ],
  [
    'a retirement annuity',
    retirement('ra'),
    [
      ['Request', 'Retirement product: Retirement Annuity (RA)'],
      [
        'Funding',
        'Contribution: Both',
        'Monthly contribution: R5,000 /month',
        'Lump sum: Adviser assistance requested',
      ],
      [
        'Retirement timeline',
        'Current age: 41',
        'Planned retirement age: 65',
        'Member of a retirement fund: Yes',
        'Which funds: A pension fund at work',
      ],
      [
        'Finances',
        'Gross monthly income: R45,000',
        'Net monthly income: R33,500.50',
        'Retirement savings: R1,200,000',
        'Tax bracket: 31–39%',
      ],
    ],
  ],
  [
    'staff benefits',
    benefitsProductDetails(
      {
        company_name: 'Kremetart Trading',
        trading_name: '',
        industry_sector: 'Retail',
        employee_count: '6-20',
        province: 'Gauteng',
      },
      'both',
      {
        monthly_budget: '56,000',
        budget_adviser_assist: false,
        contribution_structure: 'cost_shared',
        compulsory_for_all: 'not_sure',
      },
      {
        average_age_band: '30_40',
        workforce_type: 'mixed',
        has_existing_benefits: true,
        existing_benefits_description: 'A provident fund',
      },
    ),
    [
      ['Request', 'Benefit type: Both Retirement and Risk Benefits'],
      [
        'Business',
        'Company name: Kremetart Trading',
        'Industry: Retail',
        'Employees: 6–20',
        'Province: Gauteng',
      ],
      [
        'Budget',
        'Monthly budget: R56,000',
        'Contribution structure: Cost shared between employer and employees',
        'Compulsory for all staff: Not sure',
      ],
      [
        'Workforce',
        'Average age: 30–40',
        'Workforce type: Mixed workforce',
        'Existing benefits: Yes',
        'Current arrangement: A provident fund',
      ],
    ],
  ],
  [
    'a tax return',
    taxProductDetails(
      ['irp6', 'sars_audit'],
      {
        taxpayer_type: 'sole_proprietor',
        sars_registered: 'yes',
        submission_status: 'outstanding',
        tax_years: 'multiple',
      },
      {
        turnover_band: '500k_1m',
        has_foreign_income: 'no',
        under_sars_audit: 'not_sure',
        has_penalties: 'no',
      },
    ),
    [
      ['Request', 'Types: Provisional Tax (IRP6), SARS Audit / Verification Assistance'],
      [
        'Taxpayer',
        'Taxpayer type: Sole Proprietor',
        'Registered with SARS: Yes',
        'Submission status: Outstanding returns',
        'Tax years: Multiple outstanding years',
      ],
      [
        'Financial scope',
        'Annual turnover or income: R500,000 – R1m',
        'Foreign income or assets: No',
        'Under SARS audit: Not sure',
        'Penalties or interest raised: No',
      ],
    ],
  ],
  [
    'estate planning',
    {
      estateNeed: 'trust-setup',
      hasWill: 'outdated',
      estimatedEstateValue: '5,000,000',
      hasTrust: 'considering',
    },
    [
      [
        'Request',
        'Estate planning need: Trust Structure Setup',
        'Current will: Yes, but outdated',
        'Estimated estate value: R5,000,000',
        'Existing trusts: Considering it',
      ],
    ],
  ],
])('puts a quote for %s in words, in the order it was asked', (_, quote, sections) => {
  expect(read(quote)).toEqual(sections);
});

it('says how a retirement fund is to be moved, and what somebody without a plan has', () => {
  const funding = (quote: unknown) => read(quote).find(([title]) => title === 'Funding');
  expect(funding(retirement('pension_preservation'))).toEqual([
    'Funding',
    'Transferring from employer: Yes',
    'Transfer amount: R850,000',
  ]);
  const unknown = { ...preservation, transfer_not_sure: true };
  expect(funding(retirement('provident_preservation', unknown))).toContain(
    'Transfer amount: Not sure',
  );
  expect(funding(retirement('not_sure'))).toEqual([
    'Funding',
    'Currently employed: Yes',
    'Leaving an employer’s fund: No',
    'Wants to contribute monthly: Not sure',
  ]);
});

it('says once that the adviser is to propose the budget', () => {
  const business = { company_name: 'A', trading_name: 'B', industry_sector: '', province: '' };
  const quote = benefitsProductDetails(
    { ...business, employee_count: '' },
    '',
    {
      monthly_budget: '9,000',
      budget_adviser_assist: true,
      contribution_structure: '',
      compulsory_for_all: '',
    },
    {
      average_age_band: '',
      workforce_type: '',
      has_existing_benefits: null,
      existing_benefits_description: '',
    },
  );
  expect(read(quote)).toEqual([
    ['Business', 'Company name: A', 'Trading name: B'],
    ['Budget', 'Monthly budget: Adviser assistance requested'],
  ]);
});
