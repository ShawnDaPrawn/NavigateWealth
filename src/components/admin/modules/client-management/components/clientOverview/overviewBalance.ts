import { derivePolicyAssetsFromPolicies } from '@/utils/derivedPolicyAssets';
import type { AmountField } from '@/shared/budget/policyAmounts';
import type { Asset, ProfileData } from '../../types';
import type { Policy } from './policyFields';

/**
 * Match Profile's balance sheet. A linked asset is a current valuation, never a
 * benefit, a premium, a future payout or the price paid for a fixed annuity.
 * The derived rows belong to the view only. Never append them to a saved profile.
 */
export function overviewBalance(
  profile: Pick<ProfileData, 'assets' | 'liabilities'> | null,
  policies: Policy[],
  schemas?: Record<string, readonly AmountField[]>,
) {
  const assets: Asset[] = [...(profile?.assets ?? [])];
  const ids = new Set(assets.map((a) => a.id));
  for (const asset of derivePolicyAssetsFromPolicies(policies, schemas)) {
    // Compare IDs only. Similar names or amounts are not proof of a duplicate.
    if (asset.policyId && (ids.has(asset.id) || ids.has(`holding-asset:${asset.policyId}`)))
      continue;
    ids.add(asset.id);
    assets.push({
      id: asset.id,
      type: asset.assetTypeLabel,
      name: `${asset.providerName} ${asset.productType}`,
      description: `${asset.providerName} ${asset.policyNumber}`,
      value: asset.value,
      ownershipType: '',
      provider: asset.providerName,
    });
  }

  const liabilities = profile?.liabilities ?? [];
  const totalAssets = assets.reduce((s, a) => s + (Number(a.value) || 0), 0);
  const totalLiabilities = liabilities.reduce((s, l) => s + (Number(l.outstandingBalance) || 0), 0);
  const totalMonthlyDebt = liabilities.reduce((s, l) => s + (Number(l.monthlyPayment) || 0), 0);
  return {
    assets,
    totalAssets,
    totalLiabilities,
    totalMonthlyDebt,
    netWorth: totalAssets - totalLiabilities,
  };
}
