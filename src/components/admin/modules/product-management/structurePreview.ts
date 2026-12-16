/**
 * A made-up policy for "Preview on a policy" (design PM-Structure): one value
 * for every field of a structure, so the real policy layout can be shown
 * before the structure is saved. Nothing here is stored.
 */
import { BENEFICIARY_TABLE_TYPE, type BeneficiaryRow } from '@/shared/beneficiaries';
import { FUND_TABLE_TYPE, type FundHoldings } from '@/shared/funds/holdings';
import { fieldSettings } from '../../profile-sections/fieldSettings';
import { PRODUCT_CATEGORIES, type ProductCategoryId, type ProductField } from './types';

/** A fund to show in the preview: one from the fund library when it has any. */
export interface PreviewFund {
  id: string | null;
  name: string;
}

const FALLBACK_FUNDS: PreviewFund[] = [
  { id: null, name: 'Balanced fund' },
  { id: null, name: 'Global equity fund' },
];

const BENEFICIARIES: BeneficiaryRow[] = [
  { name: 'Thandi Mokoena', relationship: 'Spouse', share: 60 },
  { name: 'Lerato Mokoena', relationship: 'Daughter', share: 40 },
];

/** Made-up ID numbers, shown when the structure captures them. */
const ID_NUMBERS = ['8203150123087', '1106240456081'];
/** Unit prices that make the sample values come out in whole units. */
const UNIT_PRICES = [25, 12.5];

const SMALL_AMOUNT = /premium|contribution|fee|income|drawdown|instal/i;
/** The first large amount is what the funds add up to; later ones differ from it. */
const LARGE_AMOUNTS = [1_250_000, 3_400_000, 2_100_000, 850_000];

function sampleValue(
  field: ProductField,
  large: number,
  funds: PreviewFund[],
  asAt: string,
): unknown {
  const name = field.name || '';
  switch (field.type) {
    case 'currency':
      return SMALL_AMOUNT.test(name) ? 2500 : LARGE_AMOUNTS[large % LARGE_AMOUNTS.length];
    case 'number':
      return /age/i.test(name) ? 65 : 10;
    case 'percentage':
      return 7.5;
    case 'date':
    case 'date_inception':
      return /matur|end|expir|retire/i.test(name) ? '2041-06-30' : '2019-03-01';
    case 'boolean':
      return true;
    case 'dropdown':
      return field.options?.[0] ?? '';
    case 'long_text':
      return 'Notes captured on the policy appear here.';
    case BENEFICIARY_TABLE_TYPE:
      return fieldSettings(field).idNumber
        ? BENEFICIARIES.map((row, i) => ({ ...row, idNumber: ID_NUMBERS[i] }))
        : BENEFICIARIES;
    case FUND_TABLE_TYPE: {
      const picked = (funds.length > 0 ? funds : FALLBACK_FUNDS).slice(0, 2);
      const holdings: FundHoldings = {
        asAt,
        holdings: picked.map((fund, i) => {
          const value = picked.length === 1 ? 1_250_000 : i === 0 ? 750_000 : 500_000;
          const units = fieldSettings(field).units
            ? { units: value / UNIT_PRICES[i], unitPrice: UNIT_PRICES[i] }
            : {};
          return {
            fundId: fund.id,
            name: fund.name,
            value,
            contribution: picked.length === 1 ? 100 : i === 0 ? 60 : 40,
            ...units,
          };
        }),
      };
      return holdings;
    }
    default:
      return /policy number|policy no/i.test(name) ? 'PRV-1042817' : 'Example';
  }
}

/** The page a structure's policies are shown on: its parent's, or its own. */
export function previewPageId(id: ProductCategoryId): string {
  const categories: readonly { id: string; parentId?: string }[] = PRODUCT_CATEGORIES;
  const category = categories.find((c) => c.id === id);
  return category?.parentId ?? id;
}

export function previewPolicy({
  id,
  fields,
  providerName,
  funds = [],
  asAt,
}: {
  id: ProductCategoryId;
  fields: ProductField[];
  providerName: string;
  funds?: PreviewFund[];
  /** The date fund values are at (YYYY-MM-DD). */
  asAt: string;
}) {
  const data: Record<string, unknown> = {};
  let large = 0;
  for (const field of fields) {
    data[field.id] = sampleValue(field, large, funds, asAt);
    if (field.type === 'currency' && !SMALL_AMOUNT.test(field.name || '')) large += 1;
  }
  return { id: 'structure-preview', categoryId: id, providerName, data };
}
