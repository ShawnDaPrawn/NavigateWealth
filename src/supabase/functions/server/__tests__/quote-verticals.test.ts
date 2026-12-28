import { describe, expect, it } from 'vitest';
import {
  employeeBenefitsHtml,
  employeeBenefitsPdfFields,
} from '../quote-verticals/employeeBenefits.ts';
import { estatePlanningHtml, estatePlanningPdfFields } from '../quote-verticals/estatePlanning.ts';
import { formatRand } from '../quote-verticals/formatRand.ts';
import { investmentHtml, investmentPdfFields } from '../quote-verticals/investment.ts';
import { medicalAidHtml, medicalAidPdfFields } from '../quote-verticals/medicalAid.ts';
import { retirementHtml, retirementPdfFields } from '../quote-verticals/retirement.ts';
import { riskHtml, riskPdfFields } from '../quote-verticals/risk.ts';
import { taxPlanningHtml, taxPlanningPdfFields } from '../quote-verticals/taxPlanning.ts';
import type { QuoteProductDetails, QuotePdfField } from '../quote-verticals/types.ts';

type Row = [label: string, value: string, emailLines?: string[]];

// Each submission is rendered twice. Check the label and value of every answer
// in both copies, including PDF-only details and shorter labels in the email.
function assessment(
  name: string,
  pdf: (details: QuoteProductDetails) => QuotePdfField[],
  html: (details: QuoteProductDetails) => string,
) {
  return (details: QuoteProductDetails, rows: Row[]) => {
    expect(pdf(details)).toEqual([
      { label: 'Quote Phase', value: 'Phase 2 — ' + name + ' Assessment' },
      ...rows.map(([label, value]) => ({ label, value })),
    ]);
    const email = document.createElement('div');
    email.innerHTML = html(details);
    if (!rows.length) expect(email.textContent).toBe('');
    // The email groups household finances before qualification on risk quotes.
    const paragraphs = Array.from(email.querySelectorAll('p, li'), (line) => line.textContent);
    const expected = rows.flatMap(([label, value, lines]) => lines ?? [label + ': ' + value]);
    expect(paragraphs.sort()).toEqual(expected.sort());
  };
}

const retirement = assessment('Retirement Planning', retirementPdfFields, retirementHtml);
const investment = assessment('Investment Management', investmentPdfFields, investmentHtml);
const medical = assessment('Comprehensive Medical Aid', medicalAidPdfFields, medicalAidHtml);
const benefits = assessment('Employee Benefits', employeeBenefitsPdfFields, employeeBenefitsHtml);
const risk = assessment('Comprehensive Risk', riskPdfFields, riskHtml);
const tax = assessment('Tax Planning', taxPlanningPdfFields, taxPlanningHtml);

it.each([
  [retirement, { selected_product_id: 'ra', funding: {}, timeline: {}, financial_snapshot: {} }],
  [investment, { selected_types: [], contributions: {}, objective: {}, financial_snapshot: {} }],
  [
    medical,
    { members: { spouse: {}, children: [] }, preferences: {}, medical_aid_history: {}, health: {} },
  ],
  [benefits, { business: {}, budget: {}, workforce: {} }],
  [risk, { risk_needs: {}, personal_details: {}, health_disclosures: {} }],
  [tax, { selected_types: [], taxpayer_context: {}, financial_scope: {} }],
] as const)(
  'omits empty sections and leaves unanswered questions unknown (case %#)',
  (check, details) => {
    check(check === risk ? { risk_needs: {} } : {}, []);
    check(details, []);
  },
);

const incomes = { income_gross_monthly: '60000', income_net_monthly: 43000 };
const incomeRows: Row[] = [
  ['Gross Monthly Income', 'R60,000', ['Gross Income: R60,000']],
  ['Net Monthly Income', 'R43,000', ['Net Income: R43,000']],
];

describe('retirement', () => {
  it('distinguishes recurring savings, a lump sum and accumulated savings', () => {
    retirement(
      {
        selected_product: 'Retirement Annuity',
        selected_product_id: 'ra',
        funding: {
          contribution_type: 'Both',
          monthly: { amount_per_month: 2199.5 },
          lump_sum: { amount: 9000 },
        },
        timeline: {
          current_age: 41,
          planned_retirement_age: 65,
          member_of_retirement_fund: true,
          fund_details: 'Employer fund',
        },
        financial_snapshot: { ...incomes, current_retirement_savings: 1200000, tax_bracket: '36%' },
      },
      [
        ['Retirement Product', 'Retirement Annuity', ['Retirement Annuity']],
        ['Contribution Type', 'Both'],
        ['Monthly Contribution', 'R2,200'],
        ['Lump Sum Contribution', 'R9,000'],
        ['Current Age', '41 years'],
        ['Planned Retirement Age', '65 years'],
        ['Current Retirement Fund Member', 'Yes'],
        ['Fund(s)', 'Employer fund'],
        ...incomeRows,
        ['Current Retirement Savings', 'R1,200,000'],
        ['Tax Bracket', '36%'],
      ],
    );
  });

  it('prefers overall guidance over any previously entered amounts', () => {
    retirement(
      {
        selected_product_id: 'ra',
        funding: {
          adviser_assist: true,
          monthly: { amount_per_month: 500 },
          lump_sum: { amount: 1900 },
        },
        timeline: { member_of_retirement_fund: false },
      },
      [
        ['Contribution', 'Adviser assistance requested'],
        ['Current Retirement Fund Member', 'No'],
      ],
    );
  });

  it.each([
    [{ adviser_assist: true }, 'Adviser assist'],
    [{}, 'R0'],
  ] as const)(
    'distinguishes guidance from an empty amount for each contribution (case %#)',
    (entry, value) => {
      retirement({ selected_product_id: 'ra', funding: { monthly: entry, lump_sum: entry } }, [
        ['Monthly Contribution', value],
        ['Lump Sum Contribution', value],
      ]);
    },
  );

  it('renders a known provident transfer and suppresses an uncertain pension amount', () => {
    retirement(
      {
        selected_product_id: 'provident_preservation',
        funding: { is_transferring: true, transfer_amount: 100000 },
      },
      [
        ['Transferring from employer fund', 'Yes'],
        ['Transfer Amount', 'R100,000'],
      ],
    );
    retirement(
      {
        selected_product_id: 'pension_preservation',
        funding: { is_transferring: false, transfer_not_sure: true, transfer_amount: 80000 },
      },
      [
        ['Transferring from employer fund', 'No'],
        ['Transfer Amount', 'Not sure'],
      ],
    );
  });

  it.each([
    [true, false, 'yes', 'Yes', 'No', 'Yes'],
    [false, true, 'no', 'No', 'Yes', 'No'],
    [true, true, 'unsure', 'Yes', 'Yes', 'Not sure'],
  ])(
    'reports employment %s, fund departure %s and monthly preference %s',
    (employed, leaving, monthly, employment, departure, contribution) => {
      retirement(
        {
          selected_product_id: 'not_sure',
          funding: {
            currently_employed: employed,
            leaving_employer_fund: leaving,
            want_monthly_contributions: monthly,
          },
        },
        [
          ['Currently Employed', employment],
          ['Leaving Employer Fund', departure],
          ['Want Monthly Contributions', contribution],
        ],
      );
    },
  );

  it.each([null, undefined])('does not treat %s answers as declines', (value) => {
    retirement(
      {
        selected_product_id: 'not_sure',
        funding: { currently_employed: value, leaving_employer_fund: value },
      },
      [],
    );
    retirement(
      {
        selected_product_id: 'pension_preservation',
        funding: { is_transferring: value },
        timeline: { member_of_retirement_fund: value },
      },
      [],
    );
    retirement({ funding: { transfer_amount: 20000 } }, []);
  });
});

describe('investment', () => {
  it('keeps each contribution attached to its product and distinguishes advice from missing values', () => {
    investment(
      {
        selected_types: ['Unit trusts', 'Tax free savings'],
        contributions: {
          unit_trusts: {
            contribution_type: 'Both',
            lump_sum: { amount: 9750 },
            monthly: { amount_per_month: 1200 },
          },
          tax_free_savings: { adviser_assist: true, monthly: { amount_per_month: 1500 } },
        },
        objective: {
          primary_objective: 'Growth',
          time_horizon: '10 years',
          risk_comfort: 'Moderate',
        },
        financial_snapshot: {
          ...incomes,
          existing_investments: 'Shares',
          has_retirement_annuity: true,
          tax_bracket: '31%',
        },
      },
      [
        ['Investment Types', 'Unit trusts, Tax free savings', ['Unit trusts, Tax free savings']],
        [
          'Investment: Unit Trusts',
          'Both · Lump sum: R9,750 · Monthly: R1,200 /month',
          ['Unit Trusts: Both · Lump sum: R9,750 · Monthly: R1,200 /month'],
        ],
        [
          'Investment: Tax Free Savings',
          'Adviser assistance',
          ['Tax Free Savings: Adviser assistance'],
        ],
        ['Primary Objective', 'Growth'],
        ['Time Horizon', '10 years'],
        ['Risk Comfort', 'Moderate'],
        ...incomeRows,
        ['Existing Investments', 'Shares'],
        ['Retirement Annuity', 'Yes'],
        ['Tax Bracket', '31%'],
      ],
    );
  });

  it('keeps individual adviser choices separate from zeroes and unfilled products', () => {
    investment(
      {
        contributions: {
          local: { monthly: { adviser_assist: true }, lump_sum: {} },
          offshore: { monthly: {}, lump_sum: { adviser_assist: true } },
          other: {},
        },
        financial_snapshot: { has_retirement_annuity: false },
      },
      [
        [
          'Investment: Local',
          'Lump sum: R0 · Monthly: adviser assist',
          ['Local: Lump sum: R0 · Monthly: adviser assist'],
        ],
        [
          'Investment: Offshore',
          'Lump sum: adviser assist · Monthly: R0 /month',
          ['Offshore: Lump sum: adviser assist · Monthly: R0 /month'],
        ],
        ['Investment: Other', '—', ['Other: —']],
        ['Retirement Annuity', 'No'],
      ],
    );
    investment({ financial_snapshot: { has_retirement_annuity: null } }, []);
  });
});

describe('medical aid', () => {
  it('displays a newborn age of zero and distinguishes it from a missing age', () => {
    medical({ members: { children: [{ age: 0 }, { age: null }, { age: 6 }] } }, [
      ['Child 1', 'Age 0'],
      ['Child 2', '—'],
      ['Child 3', 'Age 6'],
    ]);
  });

  it('prefers birth dates over ages, keeps child numbering and carries history across', () => {
    medical(
      {
        members: {
          membership_type: 'Family',
          main: { dob: '1985-04-17', age: 40 },
          spouse: { age: 39 },
          children: [{ dob: '2018-03-01', age: 7 }, { age: 6 }, {}],
        },
        preferences: {
          cover_type: 'Full',
          network: 'Open',
          budget_band: 'R6,000+',
          province: 'Gauteng',
        },
        medical_aid_history: {
          current_status: 'Covered',
          current_scheme: 'Example scheme',
          current_plan: 'Family plan',
          current_tenure_band: '5 years',
          time_without_sa_medical_aid: '2 years',
          lpj_time_off_since_35: '6 months',
        },
        health: {
          has_chronic_conditions: true,
          selected_conditions: ['Asthma'],
          notes: 'Inhaler',
          applies_to_members: ['Child 1', 'Child 2'],
        },
      },
      [
        ['Membership Type', 'Family'],
        ['Main Member', '1985-04-17'],
        ['Spouse / Partner', 'Age 39'],
        ['Child 1', '2018-03-01'],
        ['Child 2', 'Age 6'],
        ['Child 3', '—'],
        ['Cover Type', 'Full'],
        ['Network Preference', 'Open'],
        ['Monthly Budget', 'R6,000+'],
        ['Province', 'Gauteng'],
        ['Current Status', 'Covered'],
        ['Current Scheme', 'Example scheme'],
        ['Current Plan', 'Family plan'],
        ['Scheme Tenure', '5 years'],
        ['Time Without Medical Aid', '2 years'],
        ['LPJ: Time Off Since 35', '6 months'],
        ['Chronic Conditions', 'Asthma, Inhaler', ['Asthma, Inhaler']],
        ['Applies To', 'Child 1, Child 2', []],
      ],
    );
  });

  it('uses the declared age when no birth date was supplied', () => {
    medical({ members: { main: { age: 48 }, spouse: { dob: '1980-01-02' } } }, [
      ['Main Member', 'Age 48'],
      ['Spouse / Partner', '1980-01-02'],
    ]);
    medical({ members: { main: {} } }, [['Main Member', '—']]);
  });
});

it.each([
  [false, 'None declared', 'No chronic conditions declared'],
  [true, 'Indicated but not specified', 'Conditions indicated but not specified'],
])(
  'distinguishes a negative disclosure from missing details (declared %s)',
  (declared, pdf, email) => {
    const expected: Row[] = [['Chronic Conditions', pdf, [email]]];
    medical({ health: { has_chronic_conditions: declared } }, expected);
    risk({ risk_needs: {}, health_disclosures: { has_conditions: declared } }, expected);
  },
);

it('keeps cover frequency, household income and health notes distinct on risk quotes', () => {
  risk(
    {
      risk_needs: {
        life_cover: { selected: true, amount: 300000 },
        disability: { selected: true },
        funeral: { selected: false, amount: 10000 },
        income_protection: { selected: true, amount_per_month: 12000 },
        illness: { selected: true, adviser_assist: true, amount: 2000 },
      },
      personal_details: {
        ...incomes,
        occupation: 'Engineer',
        smoker_status: 'non-smoker',
        highest_qualification: 'post-graduate',
        marital_status: 'civil-union',
        spouse_income_monthly: 8000,
      },
      health_disclosures: {
        has_conditions: true,
        selected_conditions: ['Asthma'],
        free_text: 'Managed',
      },
    },
    [
      ['Cover: Life Cover', 'R300,000', ['Life Cover: R300,000']],
      ['Cover: Disability', 'Amount not specified', ['Disability: Not specified']],
      ['Cover: Income Protection', 'R12,000 /month', ['Income Protection: R12,000 /month']],
      ['Cover: Illness', 'Adviser assistance requested', ['Illness: Adviser assistance requested']],
      ['Occupation', 'Engineer'],
      ...incomeRows,
      ['Smoker Status', 'Non Smoker', ['Smoker: non smoker']],
      ['Qualification', 'Post Graduate', ['Qualification: post graduate']],
      ['Marital Status', 'Civil Union', ['Marital Status: civil union']],
      ['Spouse Monthly Income', 'R8,000', ['Spouse Income: R8,000']],
      ['Chronic Conditions', 'Asthma, Managed', ['Asthma, Managed']],
    ],
  );
});

it('keeps a spouse who earns nothing apart from a question that was not asked', () => {
  const nil = { risk_needs: {}, personal_details: { spouse_income_monthly: 0 } };
  risk(nil, [['Spouse Monthly Income', 'R0', ['Spouse Income: R0']]]);
  risk({ risk_needs: {}, personal_details: {} }, []);
});

it('names every answer of an estate quote and leaves out what the form did not ask', () => {
  assessment(
    'Estate Planning',
    estatePlanningPdfFields,
    estatePlanningHtml,
  )(
    {
      selected_document: 'Last Will & Testament',
      selected_document_id: 'last_will',
      existing_documents: {
        has_valid_will: 'Yes',
        has_valid_will_id: 'yes',
        replace_existing_will: 'Not sure',
        has_living_will: '—',
        replace_existing_living_will: null,
      },
      personal_context: {
        marital_status: 'Married',
        married_in_community: 'No',
        has_minor_children: 'Yes',
        has_trusts: 'No',
        has_offshore_assets: 'Not sure',
      },
      metadata: { source: 'NavigateWealthApp' },
    },
    [
      ['Document Needed', 'Last Will & Testament'],
      ['Has a Valid Will', 'Yes'],
      ['Replace the Will', 'Not sure'],
      ['Marital Status', 'Married'],
      ['In Community of Property', 'No'],
      ['Minor Children', 'Yes'],
      ['Trusts', 'No'],
      ['Offshore Assets', 'Not sure'],
    ],
  );
  expect(estatePlanningHtml({})).toBe('');
});

it('distinguishes an employer budget from an estimated contribution requiring guidance', () => {
  benefits(
    {
      business: {
        company_name: 'Example Ltd',
        trading_name: 'Example',
        industry_sector: 'Retail',
        employee_count: 72,
        province: 'Free State',
      },
      benefit_type: 'Group risk',
      budget: {
        monthly_budget: 56000,
        contribution_structure: 'Shared',
        compulsory_for_all: 'Yes',
      },
      workforce: {
        average_age_band: '35-45',
        workforce_type: 'Permanent',
        has_existing_benefits: true,
        existing_benefits_description: 'Pension',
      },
    },
    [
      ['Company Name', 'Example Ltd'],
      ['Trading Name', 'Example'],
      ['Industry Sector', 'Retail'],
      ['Number of Employees', '72'],
      ['Province', 'Free State'],
      ['Benefit Type', 'Group risk', ['Group risk']],
      ['Monthly Budget', 'R56,000 /month'],
      ['Contribution Structure', 'Shared'],
      ['Compulsory for All Staff', 'Yes'],
      ['Average Age Band', '35-45'],
      ['Workforce Type', 'Permanent'],
      ['Existing Benefits', 'Yes'],
      ['Current Arrangement', 'Pension'],
    ],
  );
  benefits(
    {
      budget: { budget_adviser_assist: true, monthly_budget: 500 },
      workforce: { has_existing_benefits: false },
    },
    [
      ['Monthly Budget', 'Adviser guidance requested'],
      ['Existing Benefits', 'No'],
    ],
  );
  benefits({ workforce: { has_existing_benefits: null } }, []);
});

it('preserves each filing type, tax period and disclosure on the tax summary', () => {
  tax(
    {
      selected_types: ['Provisional', 'Annual'],
      taxpayer_context: {
        taxpayer_type: 'Individual',
        sars_registered: 'Yes',
        submission_status: 'Outstanding',
        tax_years: 2024,
      },
      financial_scope: {
        turnover_band: 'R500,000+',
        has_foreign_income: 'Yes',
        under_sars_audit: 'No',
        has_penalties: 'Unknown',
      },
    },
    [
      ['Tax Submission Type(s)', 'Provisional, Annual', ['Provisional', 'Annual']],
      ['Taxpayer Type', 'Individual'],
      ['Registered with SARS', 'Yes'],
      ['Submission Status', 'Outstanding'],
      ['Tax Year(s)', '2024'],
      ['Annual Turnover / Income', 'R500,000+'],
      ['Foreign Income / Offshore Assets', 'Yes'],
      ['Under SARS Audit', 'No'],
      ['Penalties / Interest Raised', 'Unknown'],
    ],
  );
});

it.each([
  ['-1200000.5', '-R1,200,001'],
  ['unknown', 'R0'],
  [1499.49, 'R1,499'],
])('formats %s consistently as rand', (amount, expected) => {
  expect(formatRand(amount)).toBe(expected);
});
