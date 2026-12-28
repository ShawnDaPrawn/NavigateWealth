import type { Adjustments, RiskCalculations } from '../types';

/** The cover that the calculation recommends, by the name its override has. */
export function calculatedCover(calculations: RiskCalculations): Record<keyof Adjustments, number> {
  const { life, disability, severeIllness, incomeProtection } = calculations;
  return {
    life: life.netShortfall,
    disability: disability.netShortfall,
    severeIllness: severeIllness.netShortfall,
    incomeProtectionTemporary: incomeProtection.temporary.netShortfall,
    incomeProtectionPermanent: incomeProtection.permanent.netShortfall,
  };
}

/** An override stays when the figures are worked out again: it overrides the new one now. */
export function rebaseAdjustments(
  adjustments: Adjustments,
  calculations: RiskCalculations,
): Adjustments {
  const calculated = calculatedCover(calculations);
  return Object.fromEntries(
    Object.entries(adjustments).map(([cover, override]) => [
      cover,
      { ...override, originalValue: calculated[cover as keyof Adjustments] },
    ]),
  );
}
