import type { QuoteProductDetails, QuotePdfField } from './types.ts';

/** The same labelled answers go to the PDF and the staff notification. */
export function estatePlanningFields(details: QuoteProductDetails): QuotePdfField[] {
  const fields = [{ label: 'Quote Phase', value: 'Phase 2 — Estate Planning Assessment' }];
  const add = (label: string, value: unknown) => {
    if (typeof value === 'string' && value && value !== '—') fields.push({ label, value });
  };
  const documents = details.existing_documents as Record<string, unknown> | undefined;
  const context = details.personal_context as Record<string, unknown> | undefined;
  add('Requested documents', details.selected_document);
  if (details.selected_document_id !== 'living_will') {
    add('Has valid Last Will', documents?.has_valid_will);
    add('Replace existing Last Will', documents?.replace_existing_will);
  }
  if (details.selected_document_id !== 'last_will') {
    add('Has Living Will', documents?.has_living_will);
    add('Replace existing Living Will', documents?.replace_existing_living_will);
  }
  add('Marital status', context?.marital_status);
  add('Married in community of property', context?.married_in_community);
  add('Minor children', context?.has_minor_children);
  add('Trusts in place', context?.has_trusts);
  add('Significant offshore assets', context?.has_offshore_assets);
  return fields;
}

/** Values have already been escaped by the quote route. */
export function estatePlanningHtml(details: QuoteProductDetails): string {
  return estatePlanningFields(details)
    .map(({ label, value }) => `<p style="margin: 8px 0;"><strong>${label}:</strong> ${value}</p>`)
    .join('');
}
