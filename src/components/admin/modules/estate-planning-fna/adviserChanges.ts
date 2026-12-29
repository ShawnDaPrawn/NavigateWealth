import type { EstateAdjustableAssumptions, EstatePlanningAdviserAdjustments } from './types';
import { formatCurrencyWhole } from '../../../../utils/currencyFormatter';

const OVERRIDE_LABELS: Record<keyof EstateAdjustableAssumptions, string> = {
  executorFeePercentage: 'Executor fee',
  conveyancingFeesPerProperty: 'Conveyancing per property',
  masterFeesEstimate: "Master's fees",
  funeralCostsEstimate: 'Funeral costs',
  spousalBequest: 'Estate passes to spouse',
  cgtMarginalRate: 'Marginal rate for CGT on death',
  predeceasedSpouseUnusedAbatement: "Predeceased spouse's unused abatement",
};

function describeOverride(key: keyof EstateAdjustableAssumptions, value: unknown): string {
  if (key === 'spousalBequest') return `${OVERRIDE_LABELS[key]}: ${value ? 'Yes' : 'No'}`;
  if (key === 'executorFeePercentage') return `${OVERRIDE_LABELS[key]}: ${value}% + VAT`;
  if (key === 'cgtMarginalRate') {
    return `${OVERRIDE_LABELS[key]}: ${Math.round(Number(value) * 10000) / 100}%`;
  }
  return `${OVERRIDE_LABELS[key]}: ${formatCurrencyWhole(Number(value))}`;
}

/** The assumptions the adviser changed, one line each. */
export function describeOverrides(adjustments?: EstatePlanningAdviserAdjustments): string[] {
  return Object.entries(adjustments?.overrides ?? {}).map(([key, value]) =>
    describeOverride(key as keyof EstateAdjustableAssumptions, value),
  );
}
