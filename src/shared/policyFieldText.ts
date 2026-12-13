/**
 * One line of text for a policy field that holds rows rather than a single
 * value: beneficiaries and funds. Every place that writes a field as plain
 * text (the portal, comparisons, extraction review, the portfolio grid, the
 * policy document) asks here first, so a list never reads as
 * "[object Object]" or JSON. Shared by the admin and the client portal.
 */
import { formatBeneficiaryText, isBeneficiaryList } from './beneficiaries.ts';
import { formatFundHoldingsText, isFundHoldings } from './funds/holdings.ts';

/** The field as one line, or null when it is not a list of rows. */
export function structuredFieldText(value: unknown): string | null {
  if (isFundHoldings(value)) return formatFundHoldingsText(value);
  if (isBeneficiaryList(value)) return formatBeneficiaryText(value);
  return null;
}
