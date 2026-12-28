import type { MedicalFNA } from '../../../services/fna-api';

/**
 * What was answered for a medical analysis, from wherever the record keeps it.
 *
 * What the adviser captured in the wizard is flat. The nested plan and health
 * figures beside it, in analyses made before December 2026, are a template of
 * the server's (35 years old, four GP visits a year, a 200% plan) and nobody's
 * answers. They are the client's own on older records only.
 */
export function medicalAnswers(inputs: Partial<MedicalFNA['inputs']> = {}) {
  if (inputs.currentAge !== undefined) {
    const { spousePartner = false, childrenCount = 0, adultDependantsCount = 0 } = inputs;
    return {
      age: inputs.currentAge,
      dependants: Number(spousePartner) + childrenCount + adultDependantsCount,
      scheme: inputs.existingPlanType,
      premium: inputs.existingTotalPremium,
      currentPlan: undefined,
      healthNeeds: undefined,
    };
  }
  const { clientAge, dependants = [], currentPlan, healthNeeds } = inputs;
  return {
    age: clientAge,
    dependants: dependants.length,
    scheme: currentPlan?.schemeName,
    premium: currentPlan?.monthlyPremium,
    currentPlan,
    healthNeeds,
  };
}
