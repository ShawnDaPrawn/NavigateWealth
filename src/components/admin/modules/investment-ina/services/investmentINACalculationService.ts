/**
 * Investment Needs Analysis (INA) Calculation Service
 * Client-side validation, formatting and display helpers.
 *
 * The money maths is NOT duplicated here: it comes from the shared engine
 * (src/shared/fna-calculations/investment.ts) that the Edge Function uses to
 * calculate the stored results, so a figure shown here matches the INA.
 */

import { validPaymentDate } from '@/shared/fna-calculations/investmentDates';
import type {
  InvestmentINAInputs,
  InvestmentGoal,
  GoalCalculationResult,
  DiscretionaryInvestment,
  RiskProfile,
} from '../types';
import {
  INA_AFFORDABILITY_LIMIT_PERCENT,
  futureValueOfLumpSum,
  futureValueOfMonthlyContributions,
  presentValueOfLumpSum,
  requiredMonthlyContribution,
  resolveInvestmentAllocations,
} from '@/shared/fna-calculations/investment';
import {
  formatCurrency as formatCurrencyWithCents,
  formatCurrencyWhole,
} from '../../../../../utils/currencyFormatter';

/**
 * Validate INA inputs
 */
export function validateInputs(inputs: Partial<InvestmentINAInputs>): {
  isValid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  // Personal information validation
  if (!inputs.currentAge || inputs.currentAge <= 0) {
    errors.push('Valid current age is required');
  }

  if (!inputs.dateOfBirth) {
    errors.push('Date of birth is required');
  }

  // Risk profile validation
  if (!inputs.clientRiskProfile) {
    errors.push('Client risk profile is required');
  }

  // Economic assumptions validation
  if (!inputs.longTermInflationRate || inputs.longTermInflationRate < 0) {
    errors.push('Valid inflation rate is required');
  }

  if (!inputs.expectedRealReturns) {
    errors.push('Expected real returns are required');
  }

  // Goals validation
  if (!inputs.goals || inputs.goals.length === 0) {
    errors.push('At least one investment goal is required');
  } else {
    inputs.goals.forEach((goal, index) => {
      const goalErrors = validateGoal(goal);
      if (goalErrors.length > 0) {
        errors.push(`Goal ${index + 1} (${goal.goalName}): ${goalErrors.join(', ')}`);
      }
    });
    errors.push(...resolveInvestmentAllocations(inputs.goals).problems);
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Validate individual goal
 */
export function validateGoal(goal: InvestmentGoal): string[] {
  const errors: string[] = [];

  if (!goal.goalName || goal.goalName.trim() === '') {
    errors.push('Goal name is required');
  }

  if (!goal.goalAmountToday || goal.goalAmountToday <= 0) {
    errors.push('Goal amount must be greater than 0');
  }

  if (goal.expectedLumpSums?.some((lump) => !validPaymentDate(lump.expectedDate))) {
    errors.push('Enter a valid expected date for every lump sum');
  }

  if (!goal.targetDate) {
    errors.push('Target date is required');
  }

  if (!goal.targetYear || goal.targetYear <= new Date().getFullYear()) {
    errors.push('Target year must be in the future');
  }

  if (!goal.useClientRiskProfile && !goal.goalSpecificRiskProfile) {
    errors.push('Risk profile is required (either client or goal-specific)');
  }

  for (const [investmentId, percent] of Object.entries(goal.linkedInvestmentAllocations ?? {})) {
    if (!goal.linkedInvestmentIds?.includes(investmentId)) continue;
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      errors.push('Investment allocation must be between 0% and 100%');
      break;
    }
  }

  return errors;
}

/**
 * Calculate years to goal
 */
export function calculateYearsToGoal(targetYear: number): number {
  const currentYear = new Date().getFullYear();
  return Math.max(0, targetYear - currentYear);
}

/**
 * Format currency (South African Rand)
 */
export function formatCurrency(amount: number, decimals: number = 0): string {
  return decimals > 0 ? formatCurrencyWithCents(amount) : formatCurrencyWhole(amount);
}

/**
 * Format percentage
 */
export function formatPercentage(value: number, decimals: number = 1): string {
  return `${(value * 100).toFixed(decimals)}%`;
}

/**
 * Calculate future value of lump sum
 */
export function calculateFutureValue(presentValue: number, rate: number, years: number): number {
  return futureValueOfLumpSum(presentValue, rate, years);
}

/**
 * Future value of monthly contributions, compounded monthly at the monthly
 * equivalent of the annual rate (a 0% rate is handled).
 */
export function calculateAnnuityFutureValue(
  monthlyPayment: number,
  annualRate: number,
  years: number,
): number {
  return futureValueOfMonthlyContributions(monthlyPayment, annualRate, Math.round(years * 12));
}

/**
 * Calculate required monthly payment to reach goal
 */
export function calculateRequiredMonthlyPayment(
  futureValue: number,
  annualRate: number,
  years: number,
): number {
  return requiredMonthlyContribution(futureValue, annualRate, Math.round(years * 12));
}

/**
 * Calculate present value (today's value of future amount)
 */
export function calculatePresentValue(futureValue: number, rate: number, years: number): number {
  return presentValueOfLumpSum(futureValue, rate, years);
}

/**
 * Determine goal status color
 */
export function getGoalStatusColor(status: string): string {
  switch (status) {
    case 'on-track':
    case 'overfunded':
      return 'green';
    case 'slight-shortfall':
      return 'yellow';
    case 'moderate-shortfall':
      return 'orange';
    case 'significant-shortfall':
      return 'red';
    default:
      return 'gray';
  }
}

/**
 * Determine goal status label
 */
export function getGoalStatusLabel(status: string): string {
  switch (status) {
    case 'on-track':
      return 'On Track';
    case 'overfunded':
      return 'Overfunded';
    case 'slight-shortfall':
      return 'Slight Shortfall';
    case 'moderate-shortfall':
      return 'Moderate Shortfall';
    case 'significant-shortfall':
      return 'Significant Shortfall';
    default:
      return 'Unknown';
  }
}

/**
 * Determine portfolio health color
 */
export function getPortfolioHealthColor(health: string): string {
  switch (health) {
    case 'excellent':
      return 'green';
    case 'good':
      return 'blue';
    case 'needs-attention':
      return 'orange';
    case 'critical':
      return 'red';
    default:
      return 'gray';
  }
}

/**
 * Calculate total discretionary capital from investments
 */
export function calculateTotalDiscretionaryCapital(investments: DiscretionaryInvestment[]): number {
  return investments
    .filter((inv) => inv.isDiscretionary)
    .reduce((sum, inv) => sum + inv.currentValue, 0);
}

/**
 * Calculate total discretionary monthly contributions
 */
export function calculateTotalDiscretionaryContributions(
  investments: DiscretionaryInvestment[],
): number {
  return investments
    .filter((inv) => inv.isDiscretionary)
    .reduce((sum, inv) => sum + inv.monthlyContribution, 0);
}

/**
 * Get expected real return for risk profile
 */
export function getExpectedRealReturn(
  riskProfile: RiskProfile,
  expectedReturns: Record<RiskProfile, number>,
): number {
  return expectedReturns[riskProfile] || 0.05; // Default to 5% if not found
}

/**
 * Generate goal summary text for display
 */
export function generateGoalSummary(result: GoalCalculationResult): string {
  const fundingPercentage = Math.round(result.fundingGap.fundingPercentage);
  const yearsToGo = result.timeHorizon.yearsToGoal;

  if (result.fundingGap.hasShortfall) {
    const shortfall = formatCurrency(result.fundingGap.gapAmount);
    const additionalMonthly = formatCurrency(
      result.requiredContributions.requiredAdditionalMonthly,
    );

    return (
      `Goal is ${fundingPercentage}% funded with a shortfall of ${shortfall}. ` +
      `Increase monthly contributions by ${additionalMonthly} to stay on track over ${yearsToGo} years.`
    );
  } else {
    const surplus = formatCurrency(Math.abs(result.fundingGap.gapAmount));

    return (
      `Goal is ${fundingPercentage}% funded${fundingPercentage > 100 ? ` with a surplus of ${surplus}` : ''}. ` +
      `Current trajectory will meet or exceed this goal in ${yearsToGo} years.`
    );
  }
}

/**
 * Calculate affordability check (as % of income)
 */
export function calculateAffordability(
  monthlyContribution: number,
  grossMonthlyIncome: number,
): {
  percentage: number;
  isAffordable: boolean;
  warningMessage?: string;
} {
  if (grossMonthlyIncome <= 0) {
    return {
      percentage: 0,
      isAffordable: true,
    };
  }

  const percentage = (monthlyContribution / grossMonthlyIncome) * 100;

  // Guideline shared with the INA engine: goal saving up to 30% of gross income
  const isAffordable = percentage <= INA_AFFORDABILITY_LIMIT_PERCENT;
  const warningMessage =
    percentage > INA_AFFORDABILITY_LIMIT_PERCENT
      ? `This represents ${percentage.toFixed(1)}% of gross income, which may be challenging to maintain`
      : undefined;

  return {
    percentage,
    isAffordable,
    warningMessage,
  };
}

export const InvestmentINACalculationService = {
  validateInputs,
  validateGoal,
  calculateYearsToGoal,
  formatCurrency,
  formatPercentage,
  calculateFutureValue,
  calculateAnnuityFutureValue,
  calculateRequiredMonthlyPayment,
  calculatePresentValue,
  getGoalStatusColor,
  getGoalStatusLabel,
  getPortfolioHealthColor,
  calculateTotalDiscretionaryCapital,
  calculateTotalDiscretionaryContributions,
  getExpectedRealReturn,
  generateGoalSummary,
  calculateAffordability,
};
