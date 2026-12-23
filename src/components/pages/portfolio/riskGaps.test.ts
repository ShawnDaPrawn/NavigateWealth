import { describe, expect, it } from 'vitest';
import { riskGaps } from './riskGaps';
import { formatCurrency } from '../../../utils/currencyFormatter';
const life = { label: 'Life', riskType: 'life', finalRecommendedCover: 500000 } as const;
const temp = {
  label: 'Temporary',
  riskType: 'incomeProtectionTemporary',
  finalRecommendedCover: 15000,
} as const;
describe('coverage units', () => {
  it('separates capital from monthly benefits', () => {
    const { description } = riskGaps([life, temp]);
    expect(description).toContain(formatCurrency(500000));
    expect(description).toContain(formatCurrency(15000) + ' per month');
    expect(description).not.toContain(formatCurrency(515000));
  });
  it('separates income periods and excludes zero gaps', () => {
    const result = riskGaps([
      temp,
      { ...temp, riskType: 'incomeProtectionPermanent', label: 'Permanent' },
      { ...life, finalRecommendedCover: 0 },
    ]);
    expect(result.count).toBe(2);
    expect(result.description.match(/per month/g)).toHaveLength(2);
    expect(riskGaps([life]).description).not.toContain('per month');
  });
});
