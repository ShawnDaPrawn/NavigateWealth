import type { LifePolicy } from '../types';

/** Section 4(q) applies to the part actually nominated to the spouse.
 * Older policies have only a beneficiary type. Never add that whole-policy
 * value on top of a percentage breakdown. */
function amountToSpouse(policy: LifePolicy): number {
  if (!policy.beneficiaries.length) {
    return policy.beneficiaryType === 'spouse' ? policy.sumAssured : 0;
  }
  let spouseShare = 0;
  let total = 0;
  for (const { relationship, percentage } of policy.beneficiaries) {
    if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) return 0;
    total += percentage;
    if (/^\s*spouse\s*$/i.test(relationship)) spouseShare += percentage;
  }
  // An overallocated nomination does not establish a valid spouse share.
  if (Math.round(total * 100) > 10_000) return 0;
  return (policy.sumAssured * Math.min(spouseShare, 100)) / 100;
}

/** Nominated benefits can be dutiable without providing estate liquidity. */
export function estatePolicyAmounts(policies: LifePolicy[]) {
  let payableToEstate = 0;
  let nominatedDeemedProperty = 0;
  let nominatedToSpouse = 0;
  for (const policy of policies) {
    if (policy.ownership !== 'client') continue;
    if (policy.payableToEstate) {
      payableToEstate += policy.sumAssured;
    } else if (!policy.isBuyAndSellPolicy && policy.policyType !== 'group_life') {
      nominatedDeemedProperty += policy.sumAssured;
      nominatedToSpouse += amountToSpouse(policy);
    }
  }
  return { payableToEstate, nominatedDeemedProperty, nominatedToSpouse };
}
