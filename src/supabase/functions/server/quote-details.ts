/**
 * What a visitor answered in a quote form, as the office's email and the PDF attached to it
 * say it. The words come from `src/shared/quotes/`, which staff's page and download read too.
 */
import { quoteSections } from '../../../shared/quotes/quoteDetails.ts';
import { escapeHtml } from './shared-validation-utils.ts';

/** Identity and passport numbers stay in the submission: an email is no place for them. */
const sections = (details: unknown) =>
  quoteSections(
    JSON.parse(
      JSON.stringify(details ?? null, (key, value) =>
        /(id|identity|passport)_?number/i.test(key) ? undefined : value,
      ),
    ),
  );

export const quotePdfFields = (details: unknown) =>
  sections(details).flatMap(({ prefix, rows }) =>
    rows.map(({ label, value }) => ({ label: prefix ? `${prefix}: ${label}` : label, value })),
  );

/**
 * SECURITY (SECURITY-AUDIT S10): the form is open to anybody and accepts any field, so the
 * names of the fields are a stranger's words as much as the answers are. All three are
 * escaped here, where they enter the page.
 */
export const quoteHtml = (details: unknown) =>
  sections(details)
    .map(
      ({ title, rows }) =>
        `<h4 style="margin: 12px 0 4px; color: #374151;">${escapeHtml(title)}</h4>` +
        rows
          .map(
            ({ label, value }) =>
              `<p style="margin: 4px 0;"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`,
          )
          .join(''),
    )
    .join('');
