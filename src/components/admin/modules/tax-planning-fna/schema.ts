/**
 * Tax Planning FNA Validation Schemas
 * Zod schemas for form validation and type inference
 */

import { z } from 'zod';
import { TAX_YEAR } from '../../../../shared/tax/taxYear';
import { formatCurrencyWhole } from '../../../../utils/currencyFormatter';

// ==================== INPUT VALIDATION ====================

const positiveNumber = z.number().min(0, 'Cannot be negative');

export function taxMedicalProblem(inputs: {
  medicalSchemeMembers?: number;
  medicalSchemeContributions?: number;
}): string | null {
  const members = inputs.medicalSchemeMembers ?? 0;
  if (!Number.isInteger(members) || members < 0) {
    return 'Enter a whole number of medical scheme members, or zero.';
  }
  if (members === 0 && (inputs.medicalSchemeContributions ?? 0) > 0) {
    return 'Enter the medical scheme members covered by the fees, or remove the scheme fees.';
  }
  return null;
}

export const TaxPlanningInputSchema = z
  .object({
    // A) Client Profile
    age: z.number().min(18, 'Minimum age is 18').max(120, 'Maximum age is 120'),
    maritalStatus: z.enum(['single', 'married_in_community', 'married_out_community']),
    taxResidency: z.enum(['resident', 'non_resident', 'dual']),
    numberOfDependants: z.number().int().min(0, 'Cannot be negative'),

    // B) Income Streams (Raw, Gross, Annual)
    employmentIncome: positiveNumber,
    variableIncome: positiveNumber,
    businessIncome: positiveNumber,
    rentalIncome: positiveNumber,
    interestIncome: positiveNumber,
    dividendIncome: positiveNumber,
    foreignIncome: positiveNumber,
    capitalGainsRealised: positiveNumber,

    // C) Contributions & Allowances
    raContributions: positiveNumber,
    tfsaContributionsLifetime: positiveNumber.refine(
      (val) => val <= 500000,
      'TFSA lifetime contributions cannot exceed R500,000',
    ),
    medicalSchemeMembers: z.number().int().min(0, 'Cannot be negative'),

    // D) Optional refinements (absent on FNAs saved before they existed)
    employerFundContributions: positiveNumber.optional(),
    rentalExpenses: positiveNumber.optional(),
    businessExpenses: positiveNumber.optional(),
    tfsaContributionsThisYear: positiveNumber
      .refine(
        (val) => val <= TAX_YEAR.taxFreeSavings.annualLimit,
        `TFSA contributions this year cannot exceed ${formatCurrencyWhole(TAX_YEAR.taxFreeSavings.annualLimit)}`,
      )
      .optional(),
    medicalSchemeContributions: positiveNumber.optional(),
    outOfPocketMedicalExpenses: positiveNumber.optional(),
    hasDisability: z.boolean().optional(),
  })
  .superRefine((input, ctx) => {
    const message = taxMedicalProblem(input);
    if (message) ctx.addIssue({ code: 'custom', path: ['medicalSchemeMembers'], message });
  });

export type TaxPlanningFormValues = z.infer<typeof TaxPlanningInputSchema>;

// ==================== ADJUSTMENT LOG VALIDATION ====================

export const AdjustmentLogSchema = z.object({
  id: z.string().min(1),
  field: z.string().min(1),
  originalValue: z.union([z.number(), z.string()]),
  newValue: z.union([z.number(), z.string()]),
  reason: z.string().min(5, 'Please provide a reason for the adjustment (minimum 5 characters)'),
  timestamp: z.date(),
});

export type AdjustmentLogFormValues = z.infer<typeof AdjustmentLogSchema>;
