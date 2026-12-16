/**
 * What the beneficiaries of a policy are called, and the one line under that
 * heading saying how they are paid.
 *
 * - A retirement fund's death benefit is paid by its trustees under section
 *   37C of the Pension Funds Act, so its beneficiaries are nominations.
 * - A living annuity, an endowment and risk cover pay the people named on the
 *   policy directly.
 * - Business cover pays a business, a partner or a creditor: "Proceeds paid to".
 *
 * A structure can choose the heading for its products (`kind`, a field
 * setting): an approved group life scheme pays through a fund's trustees too.
 * A living annuity still pays its beneficiaries directly, whatever is chosen.
 */
import type { BeneficiaryHeadingKind } from './fieldSettings';

/** Categories whose products are retirement funds (unless a living annuity). */
const RETIREMENT_FUND_CATEGORIES = new Set([
  'retirement_pre',
  'retirement_planning',
  'employee_benefits_retirement',
]);

export interface BeneficiaryHeading {
  title: string;
  note: string;
  /** What the schedule says when no one is captured. */
  empty: string;
  /** The button that opens the policy to capture them. */
  addLabel: string;
}

/** The heading a category's products take unless their structure chooses one. */
export function categoryHeadingKind(categoryId?: string): BeneficiaryHeadingKind {
  return categoryId && RETIREMENT_FUND_CATEGORIES.has(categoryId) ? 'nominated' : 'direct';
}

const PEOPLE = { empty: 'No beneficiaries captured', addLabel: 'Add beneficiaries' };

export function beneficiaryHeading({
  categoryId,
  productType,
  business,
  kind,
}: {
  categoryId?: string;
  /** The policy's product or fund type, e.g. "Living Annuity". */
  productType?: string;
  /** The business purpose of risk cover, when it is business cover. */
  business?: boolean;
  /** The heading the structure chose; left out, the category decides. */
  kind?: BeneficiaryHeadingKind;
}): BeneficiaryHeading {
  if (business) {
    return {
      title: 'Proceeds paid to',
      note: '',
      empty: 'No one captured to receive the proceeds',
      addLabel: 'Add who is paid',
    };
  }
  const livingAnnuity = /living annuity/i.test(productType || '');
  if ((kind ?? categoryHeadingKind(categoryId)) === 'nominated' && !livingAnnuity) {
    return {
      title: 'Nominated beneficiaries',
      note: 'Section 37C applies: the trustees decide who is paid.',
      ...PEOPLE,
    };
  }
  return {
    title: 'Beneficiaries',
    note: 'Paid to them directly, not through the estate.',
    ...PEOPLE,
  };
}

/** The field that says what kind of product a policy is, if the structure has one. */
export function isProductTypeField(field: { keyId?: unknown; name?: string }): boolean {
  if (field.keyId === 'retirement_fund_type' || field.keyId === 'invest_product_type') return true;
  return /^(product|fund) type$/i.test(String(field.name || '').trim());
}
