import {
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  answerOption,
} from '@/shared/client-profile';
import type { PersonalDetails } from './WillDraftingTypes';

const BY_REGIME: Record<string, PersonalDetails['maritalStatus']> = {
  in_community: 'married_cop',
  out_community_accrual: 'married_anc',
  out_community_no_accrual: 'married_anc_no_accrual',
  'customary-marriage': 'married_customary',
};

/**
 * The marital status a will draft starts with, from the status and the regime
 * on the client's record. The adviser can change it. A marriage without a
 * recorded regime is taken as in community of property, which it is by law
 * when there is no antenuptial contract.
 */
export function willMaritalStatus(
  status: unknown,
  regime: unknown,
): PersonalDetails['maritalStatus'] {
  const recorded = answerOption(MARITAL_STATUS_OPTIONS, status)?.value;
  const byRegime = BY_REGIME[answerOption(MARITAL_REGIME_OPTIONS, regime)?.value ?? ''];
  if (recorded === 'married') return byRegime ?? 'married_cop';
  if (recorded === 'divorced' || recorded === 'widowed') return recorded;
  return !status && byRegime ? byRegime : 'single';
}
