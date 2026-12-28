import { formatCurrencyWhole } from '../../../../../utils/currencyFormatter';
import type { LifePolicy } from '../types';

/**
 * Who a life policy pays decides whether the estate gets the money, and the
 * policy register does not record it: `estate-client-records.ts` counts an
 * individual policy as paid to the estate. The adviser has to know that, because
 * "sufficient liquidity" can rest on a policy that pays the spouse.
 */
export function unrecordedPayeeNotes(policies: LifePolicy[]): string[] {
  const counted = policies.filter(
    (policy) => String(policy.id).startsWith('policy-life:') && policy.payableToEstate,
  );
  if (counted.length === 0) return [];
  const total = formatCurrencyWhole(counted.reduce((sum, policy) => sum + policy.sumAssured, 0));
  return [
    `The policy register does not record who a life policy pays, so ${total} of life cover is counted as paid to the estate: as cash for its debts and costs, and with an executor's fee on it. Where a beneficiary is nominated, the estate does not receive that money. Check the nominations before relying on the liquidity result.`,
  ];
}
