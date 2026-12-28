/**
 * What the quote forms offer as answers and keep as a code. The forms list them, and
 * `quoteDetails.ts` writes them in words wherever a quote is read.
 */

interface Answer {
  value: string;
  label: string;
}

export const COVER_NAMES = {
  life_cover: 'Life Cover',
  lump_sum_disability: 'Lump Sum Disability',
  severe_illness: 'Severe Illness',
  income_protection: 'Income Protection',
} as const;

export const INVESTMENT_NAMES = {
  unit_trust: 'Unit Trust',
  tfsa: 'Tax-Free Savings Account (TFSA)',
  endowment: 'Endowment',
  offshore_unit_trust: 'Offshore Unit Trust',
  offshore_endowment: 'Offshore Endowment',
  not_sure: 'Not sure — require adviser assistance',
} as const;

export const SMOKER_OPTIONS: Answer[] = [
  { value: 'non-smoker', label: 'Non-smoker' },
  { value: 'smoker', label: 'Smoker' },
  { value: 'occasional', label: 'Occasional / Social' },
  { value: 'prefer-not-to-say', label: 'Prefer not to say' },
];

export const QUALIFICATION_OPTIONS: Answer[] = [
  { value: 'matric', label: 'Matric / Grade 12' },
  { value: 'certificate', label: 'Certificate / Diploma' },
  { value: 'bachelors', label: "Bachelor's Degree" },
  { value: 'honours', label: 'Honours Degree' },
  { value: 'masters', label: "Master's Degree" },
  { value: 'doctorate', label: 'Doctorate / PhD' },
  { value: 'professional', label: 'Professional Qualification (CA, CFA, etc.)' },
  { value: 'other', label: 'Other' },
];

export const MARITAL_OPTIONS: Answer[] = [
  { value: 'single', label: 'Single' },
  { value: 'married', label: 'Married' },
  { value: 'divorced', label: 'Divorced' },
  { value: 'widowed', label: 'Widowed' },
  { value: 'life-partner', label: 'Life Partner' },
];

/** The estate planning form: one page of questions, sent by their ids. */
export const ESTATE_QUESTIONS = [
  {
    id: 'estateNeed',
    label: 'Estate planning need',
    type: 'select' as const,
    required: true,
    options: [
      { value: 'trust-setup', label: 'Trust Structure Setup' },
      { value: 'succession', label: 'Succession Planning' },
      { value: 'estate-duty', label: 'Estate Duty Planning' },
      { value: 'business-succession', label: 'Business Succession' },
      { value: 'buy-sell', label: 'Buy-Sell Agreement' },
      { value: 'general', label: 'General Consultation' },
    ],
  },
  {
    id: 'hasWill',
    label: 'Do you have a current will?',
    type: 'select' as const,
    required: true,
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'outdated', label: 'Yes, but outdated' },
    ],
  },
  {
    id: 'estimatedEstateValue',
    label: 'Estimated estate value (R)',
    type: 'currency' as const,
    placeholder: '5,000,000',
    required: false,
  },
  {
    id: 'hasTrust',
    label: 'Do you have existing trust structures?',
    type: 'select' as const,
    required: false,
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'considering', label: 'Considering it' },
    ],
  },
];
