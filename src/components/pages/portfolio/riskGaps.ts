import type { FinalRiskNeed } from '../../admin/modules/risk-planning-fna';
import { formatCurrency } from '../../../utils/currencyFormatter';

/** A monthly benefit cannot be added to a once-off payment or another cover period. */
export function riskGaps(
  needs: Pick<FinalRiskNeed, 'label' | 'riskType' | 'finalRecommendedCover'>[],
) {
  const gaps = needs.filter((n) => n.finalRecommendedCover > 0);
  const recurring = (n: (typeof gaps)[number]) =>
    n.riskType === 'incomeProtectionTemporary' || n.riskType === 'incomeProtectionPermanent';
  const capital = gaps.filter((n) => !recurring(n));
  const once = capital.reduce((total, n) => total + n.finalRecommendedCover, 0);
  const amounts = gaps
    .filter(recurring)
    .map((n) => n.label + ' — ' + formatCurrency(n.finalRecommendedCover) + ' per month');
  if (once)
    amounts.unshift(
      formatCurrency(once) + ' once off for ' + capital.map((n) => n.label).join(', '),
    );
  const severity: 'high' | 'medium' | 'low' =
    once > 1_000_000 ? 'high' : once > 500_000 || gaps.some(recurring) ? 'medium' : 'low';
  return {
    count: gaps.length,
    description: amounts.join('. ') + (amounts.length ? '.' : ''),
    severity,
  };
}
