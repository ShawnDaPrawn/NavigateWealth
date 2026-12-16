/**
 * The benefit names a provider uses in its policy documents, and which of our
 * benefits each one means (`config:provider-terms:{providerId}`). Document AI
 * reads them when it extracts a policy document: a benefit the document names
 * this way is mapped without guessing. Shown and edited on the provider's
 * page (`ProviderTermsCard`).
 *
 * The record also holds product-name mappings, which no reader uses yet; a
 * save keeps them as they were.
 */

export interface ProviderTerms {
  providerId: string;
  providerName: string;
  /** The provider's benefit name → our benefit key. */
  benefitMappings: Record<string, string>;
  /** The provider's product name → our product. Stored, not read by extraction. */
  productMappings: Record<string, string>;
  updatedAt: string;
  updatedBy: string;
}

/** What a save sends; the server dates the record. */
export type ProviderTermsToSave = Pick<
  ProviderTerms,
  'providerId' | 'providerName' | 'benefitMappings' | 'productMappings'
>;

export interface TermRow {
  term: string;
  key: string;
  /** Our benefit's name, or the stored key when it is not one we know. */
  benefit: string;
}

/** Our benefits a provider's name can mean (the keys extraction maps to). */
export const BENEFIT_OPTIONS = [
  { value: 'risk_life_cover', label: 'Life Cover' },
  { value: 'risk_severe_illness', label: 'Severe Illness / Critical Illness' },
  { value: 'risk_disability', label: 'Capital Disability' },
  { value: 'risk_temporary_icb', label: 'Income Protection (Temporary)' },
  { value: 'risk_permanent_icb', label: 'Income Protection (Permanent)' },
  { value: 'risk_monthly_premium', label: 'Risk Premium' },
  { value: 'medical_aid_plan_type', label: 'Medical Aid Plan Type' },
  { value: 'medical_aid_monthly_premium', label: 'Medical Aid Premium' },
  { value: 'medical_aid_dependents', label: 'Medical Aid Dependents' },
  { value: 'retirement_fund_type', label: 'Retirement Fund Type' },
  { value: 'retirement_fund_value', label: 'Retirement Fund Value' },
  { value: 'retirement_monthly_contribution', label: 'Retirement Contribution' },
  { value: 'post_retirement_capital_value', label: 'Living Annuity Capital' },
  { value: 'post_retirement_drawdown_amount', label: 'Living Annuity Income' },
  { value: 'post_retirement_fixed_annuity_income', label: 'Fixed Annuity Income' },
  { value: 'invest_product_type', label: 'Investment Product Type' },
  { value: 'invest_current_value', label: 'Investment Current Value' },
  { value: 'invest_monthly_contribution', label: 'Investment Contribution' },
  { value: 'eb_group_life_cover', label: 'Group Life Cover' },
  { value: 'eb_group_disability', label: 'Group Disability Cover' },
  { value: 'eb_group_ip_monthly', label: 'Group Income Protection' },
  { value: 'eb_monthly_premium', label: 'Employee Benefits Premium' },
] as const;

export function benefitName(key: string): string {
  return BENEFIT_OPTIONS.find((option) => option.value === key)?.label ?? key;
}

/** One row per benefit name, in alphabetical order. */
export function termRows(mappings: Record<string, string> | null | undefined): TermRow[] {
  return Object.entries(mappings ?? {})
    .map(([term, key]) => ({ term, key, benefit: benefitName(key) }))
    .sort((a, b) => a.term.localeCompare(b.term));
}

/** Extraction matches names without regard to case or surrounding spaces. */
const sameTerm = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Adds a name, or changes what it means. A name that differs only in case or
 * spacing replaces the old one, because extraction would treat them as one.
 */
export function withTerm(
  mappings: Record<string, string>,
  term: string,
  key: string,
): Record<string, string> {
  const name = term.trim();
  const kept = Object.entries(mappings).filter(([existing]) => !sameTerm(existing, name));
  return Object.fromEntries([...kept, [name, key]]);
}

export function withoutTerm(
  mappings: Record<string, string>,
  term: string,
): Record<string, string> {
  return Object.fromEntries(Object.entries(mappings).filter(([existing]) => existing !== term));
}

/** What the save sends: the edited benefit names, everything else as stored. */
export function termsToSave(
  providerId: string,
  providerName: string,
  stored: ProviderTerms | null | undefined,
  benefitMappings: Record<string, string>,
): ProviderTermsToSave {
  return {
    providerId,
    providerName,
    benefitMappings,
    productMappings: stored?.productMappings ?? {},
  };
}
