/** Estate planning — the same labelled answers for the PDF and the staff email. */
import type { QuoteProductDetails, QuotePdfField } from './types.ts';

export function estatePlanningPdfFields(productDetails: QuoteProductDetails): QuotePdfField[] {
  const documents = (productDetails.existing_documents ?? {}) as Record<string, unknown>;
  const context = (productDetails.personal_context ?? {}) as Record<string, unknown>;

  // The form sends a dash, or nothing, for a question it did not ask.
  const answers: [string, unknown][] = [
    ['Quote Phase', 'Phase 2 — Estate Planning Assessment'],
    ['Document Needed', productDetails.selected_document],
    ['Has a Valid Will', documents.has_valid_will],
    ['Replace the Will', documents.replace_existing_will],
    ['Has a Living Will', documents.has_living_will],
    ['Replace the Living Will', documents.replace_existing_living_will],
    ['Marital Status', context.marital_status],
    ['In Community of Property', context.married_in_community],
    ['Minor Children', context.has_minor_children],
    ['Trusts', context.has_trusts],
    ['Offshore Assets', context.has_offshore_assets],
  ];
  return answers.flatMap(([label, value]) =>
    typeof value === 'string' && value && value !== '—' ? [{ label, value }] : [],
  );
}

export function estatePlanningHtml(productDetails: QuoteProductDetails): string {
  return estatePlanningPdfFields(productDetails)
    .slice(1)
    .map(({ label, value }) => `<p style="margin: 4px 0;"><strong>${label}:</strong> ${value}</p>`)
    .join('');
}
