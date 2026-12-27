import { RISK_PROFILE_LABELS } from './constants';
import { formatPercentage } from './services/investmentINACalculationService';
import type { InvestmentINAAdviserAdjustments, RiskProfile } from './types';

/** The assumptions the adviser changed, one line each. */
export function describeOverrides(adjustments?: InvestmentINAAdviserAdjustments): string[] {
  const overrides = adjustments?.overrides ?? {};
  const lines: string[] = [];
  if (overrides.clientRiskProfile) {
    lines.push(`Risk profile: ${RISK_PROFILE_LABELS[overrides.clientRiskProfile as RiskProfile]}`);
  }
  if (overrides.longTermInflationRate !== undefined) {
    lines.push(`Inflation: ${formatPercentage(overrides.longTermInflationRate)}`);
  }
  if (overrides.expectedRealReturns) {
    lines.push('Expected real returns by risk profile');
  }
  return lines;
}
