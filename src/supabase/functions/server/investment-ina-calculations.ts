/**
 * investment-ina-calculations.ts — INA goal-based investment math + domain types
 * (Phase 7 max-lines split). The goal maths itself lives in the shared engine,
 * src/shared/fna-calculations/investment.ts; this file adds the KV-backed
 * pieces (versioning, auto-populate) and the logged entry point the routes use.
 */
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { nextVersion } from './fna-versioning.ts';
import { readInvestmentPolicy, unwrapPolicyRegister } from './estate-client-records.ts';
import {
  calculateINA,
  formatRands,
  type INAInputs,
  type INAResults,
} from '../../../shared/fna-calculations/investment.ts';

const log = createModuleLogger('investment-ina-calculations');

export type {
  INAGoalInput as INAGoal,
  INALumpSumInput as LumpSumEntry,
  INAInputs,
  INAFundingGap as FundingGap,
  INAGoalResult as GoalResult,
  INALinkedInvestmentResult as LinkedInvestmentResult,
  INALumpSumResult as LumpSumResult,
  INAResults,
} from '../../../shared/fna-calculations/investment.ts';
export { INACalculationError } from '../../../shared/fna-calculations/investment.ts';
export interface VersionedSession {
  version: number;
  status?: string;
  [key: string]: unknown;
}
export interface DiscretionaryInvestment {
  id: string;
  productName: string;
  provider: string;
  currentValue: number;
  monthlyContribution: number;
  isDiscretionary: boolean;
}

export async function getNextVersionNumber(clientId: string): Promise<number> {
  const inas = await kv.getByPrefix(`investment-ina:client:${clientId}:`);
  // Highest stored version, not how many are stored — see fna-versioning.ts.
  return nextVersion(inas);
}

/**
 * Default economic assumptions
 */
export function getDefaultEconomicAssumptions() {
  return {
    longTermInflationRate: 0.06,
    expectedRealReturns: {
      conservative: 0.02,
      moderate: 0.035,
      balanced: 0.05,
      growth: 0.065,
      aggressive: 0.08,
    },
  };
}

/**
 * The client's investments from the policy register (Policy details), which
 * is where the platform keeps them. This used to read `policies:{clientId}`,
 * a key nothing writes, so every goals analysis found no investments and
 * counted none of the client's existing capital.
 *
 * The id is the policy's own: `goalLinksByPolicyId` marks a goal's
 * investments in the policy tables by it.
 */
export function investmentsFromRegister(register: unknown): DiscretionaryInvestment[] {
  return unwrapPolicyRegister(register).flatMap((policy) => {
    const investment = readInvestmentPolicy(policy);
    if (!investment || !policy.id) return [];
    const { provider, productType, currentValue, monthlyContribution } = investment;
    return [
      {
        id: String(policy.id),
        productName: [provider, productType || 'Investment'].filter(Boolean).join(' '),
        provider,
        currentValue,
        monthlyContribution,
        isDiscretionary: true,
      },
    ];
  });
}

/**
 * Auto-populate Investment INA inputs from the client's profile and policies.
 * A read that fails is raised, not answered with "no investments": the wizard
 * then tells the adviser the records did not load.
 */
export async function autoPopulateFromProfile(clientId: string) {
  log.info('📋 Auto-populating Investment INA for client:', { clientId });
  const { investmentAutoPopulateFromResolver } = await import('./form-prefill-auto-populate.ts');
  const step1 = await investmentAutoPopulateFromResolver(clientId);
  const discretionaryInvestments = investmentsFromRegister(
    await kv.get(`policies:client:${clientId}`),
  );
  const total = (field: 'currentValue' | 'monthlyContribution') =>
    discretionaryInvestments.reduce((sum, investment) => sum + investment[field], 0);

  return {
    ...step1,
    ...getDefaultEconomicAssumptions(),
    discretionaryInvestments,
    totalDiscretionaryCapitalCurrent: total('currentValue'),
    totalDiscretionaryMonthlyContributions: total('monthlyContribution'),
    goals: [],
  };
}

/**
 * Calculate Investment INA results with the shared engine
 * (src/shared/fna-calculations/investment.ts). Throws INACalculationError
 * for inputs it cannot calculate; the route answers those with a 400.
 */
export function calculateInvestmentINA(inputs: INAInputs, now: Date = new Date()): INAResults {
  log.info('🧮 Calculating Investment INA...');
  return calculateINA(inputs, now);
}

/**
 * A whole-rand amount with comma thousands, without the "R" (callers add it):
 * 2000000 → "2,000,000". Formatted by hand because en-ZA gives spaces in Deno.
 */
export function formatCurrency(amount: number): string {
  return formatRands(amount);
}
