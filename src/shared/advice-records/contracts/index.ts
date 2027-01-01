/** Every advice contract the practice starts with, in the order they are picked from. */
import type { AdviceContract } from '../contract.ts';
import { BUSINESS_CONTRACTS, ESTATE_CONTRACTS } from './business.ts';
import { HEALTH_CONTRACTS } from './health.ts';
import { INVESTMENT_CONTRACTS } from './investments.ts';
import { RETIREMENT_CONTRACTS } from './retirement.ts';
import { RISK_CONTRACTS } from './risk.ts';

export const ADVICE_CONTRACTS: readonly AdviceContract[] = [
  ...RISK_CONTRACTS,
  ...INVESTMENT_CONTRACTS,
  ...RETIREMENT_CONTRACTS,
  ...HEALTH_CONTRACTS,
  ...BUSINESS_CONTRACTS,
  ...ESTATE_CONTRACTS,
];
