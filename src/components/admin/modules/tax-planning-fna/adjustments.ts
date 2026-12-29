/** What an adviser can change in step 3 of a tax analysis, and how it reads. */
import { formatCurrencyWhole } from '../../../../utils/currencyFormatter';
import type { TaxPlanningInputs } from './types';

type Field = keyof TaxPlanningInputs;

export const INCOME_FIELDS = [
  ['employmentIncome', 'Employment Income'],
  ['variableIncome', 'Variable (Bonus)'],
  ['businessIncome', 'Business Income'],
  ['businessExpenses', 'Business Expenses'],
  ['rentalIncome', 'Rental Income'],
  ['rentalExpenses', 'Rental Expenses'],
  ['capitalGainsRealised', 'Capital Gains'],
  ['foreignIncome', 'Foreign Income'],
] as const satisfies readonly (readonly [Field, string])[];

export const DEDUCTION_FIELDS = [
  ['raContributions', 'RA Contributions'],
  ['employerFundContributions', 'Pension / Provident Contributions'],
  ['tfsaContributionsThisYear', 'TFSA Contributions This Year'],
  ['medicalSchemeMembers', 'Medical Members'],
  ['medicalSchemeContributions', 'Medical Scheme Contributions'],
  ['outOfPocketMedicalExpenses', 'Out-of-Pocket Medical Expenses'],
] as const satisfies readonly (readonly [Field, string])[];

const LABELS = new Map<Field, string>([...INCOME_FIELDS, ...DEDUCTION_FIELDS]);

/** The name the field has on the screen. A stored analysis may hold others. */
export const adjustmentLabel = (field: Field): string => LABELS.get(field) ?? field;

/** Medical scheme members is a count; every other field is rands. */
export const isCount = (field: Field): boolean => field === 'medicalSchemeMembers';

export const adjustmentValue = (field: Field, value: number | string): string =>
  isCount(field) ? String(value) : formatCurrencyWhole(Number(value));
