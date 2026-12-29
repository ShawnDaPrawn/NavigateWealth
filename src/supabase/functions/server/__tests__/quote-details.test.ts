/**
 * The answers of a quote form in the office's email and in the PDF attached to it. What each
 * form's answers read like is tested with the forms, in `src/site/__tests__/quoteInWords.test.ts`.
 */
import { expect, it } from 'vitest';
import { quoteHtml, quotePdfFields } from '../quote-details.ts';

const quote = {
  phase: 2,
  vertical: 'Investment',
  selected_types: ['Unit Trust'],
  contributions: { unit_trust: { monthly: { amount_per_month: 1500 } } },
  financial_snapshot: { income_gross_monthly: 45000, tax_bracket: null },
  metadata: { source: 'hidden' },
};

it('says the same in the email and in the PDF, which has no headings', () => {
  expect(quotePdfFields(quote)).toEqual([
    { label: 'Types', value: 'Unit Trust' },
    { label: 'Investment: Unit Trust', value: 'Monthly: R1,500 /month' },
    { label: 'Gross monthly income', value: 'R45,000' },
  ]);
  const text = quoteHtml(quote)
    .replace(/<\/(h4|p)>/g, '\n')
    .replace(/<[^>]+>/g, '');
  expect(text.trim().split('\n')).toEqual([
    'Request',
    'Types: Unit Trust',
    'Contributions',
    'Unit Trust: Monthly: R1,500 /month',
    'Finances',
    'Gross monthly income: R45,000',
  ]);
});

it('writes whatever a stranger sent as text, in a heading, a label and an answer', () => {
  const tag = '<img src=x onerror=alert(1)>';
  const html = quoteHtml({ [tag]: { [tag]: tag }, note: `"R&D" ${tag}`, list: [{ [tag]: tag }] });
  expect(html).not.toContain('<img');
  expect(html.match(/&lt;img src=x onerror=alert\(1\)&gt;/gi)).toHaveLength(6);
  expect(html).toContain('&quot;R&amp;D&quot;');
  expect(quotePdfFields({ note: 'R&D' })).toEqual([{ label: 'Note', value: 'R&D' }]);
});

it('keeps identity and passport numbers out of an email', () => {
  const willDraft = {
    personalInfo: { firstName: 'Bongani', idNumber: '8506155012089' },
    executor: { primary: { fullName: 'Lee', id_number: '0101015000082' } },
    beneficiaries: [{ fullName: 'Naledi', passportNumber: 'A01234567' }],
  };
  const said = JSON.stringify(quotePdfFields({ willDraft })) + quoteHtml({ willDraft });
  for (const name of ['Bongani', 'Lee', 'Naledi']) expect(said).toContain(name);
  expect(said).not.toMatch(/8506155012089|0101015000082|A01234567|number/i);
});

it.each([{}, null, undefined, 'text', []])('has nothing to say about %j', (nothing) => {
  expect(quotePdfFields(nothing)).toEqual([]);
  expect(quoteHtml(nothing)).toBe('');
});
