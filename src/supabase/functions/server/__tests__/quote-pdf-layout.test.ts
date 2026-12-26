import { expect, it, vi } from 'vitest';
import { PDFDocument, StandardFonts } from 'npm:pdf-lib';
import { generateContactPdf } from '../contact-pdf-generator.ts';
import { estatePlanningFields } from '../quote-verticals/estatePlanning.ts';
import { riskPdfFields } from '../quote-verticals/risk.ts';
import type { QuotePdfField } from '../quote-verticals/types.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const render = (fields: QuotePdfField[], title = 'Quote request') =>
  Buffer.from(
    generateContactPdf({
      formType: 'quote',
      title,
      submittedAt: '2026-01-15T14:30:00Z',
      fields: [
        ...['Full Name', 'Email', 'Phone', 'Service', 'Stage'].map((label) => ({
          label,
          value: 'Fixture',
        })),
        ...fields,
      ],
    }),
    'base64',
  );

it('allows space for both the marriage question and its answer', async () => {
  const bytes = render(
    estatePlanningFields({
      personal_context: { married_in_community: 'No', has_minor_children: 'Yes' },
    }),
  );
  const source = bytes.toString('latin1');
  const output = await PDFDocument.load(bytes.toString('base64'));
  const bold = await output.embedFont(StandardFonts.HelveticaBold);
  const label = source.match(/([\d.]+) ([\d.]+) Td\n\(([^()\n]*community[^()\n]*)\) Tj/)!;
  const answer = source.match(/([\d.]+) ([\d.]+) Td\n\(No\) Tj/)!;
  expect(Number(label[1]) + bold.widthOfTextAtSize(label[3], 10) + 5).toBeLessThanOrEqual(
    Number(answer[1]),
  );
  expect(source).toContain('(Minor children:) Tj');
});

it('wraps a wide heading while keeping the full applicant name in the table', () => {
  const name = 'W'.repeat(180);
  const source = render([{ label: 'Applicant', value: name }], 'Quote Request - ' + name).toString(
    'latin1',
  );
  expect(source).toContain('(Quote Request) Tj');
  expect(source).not.toContain(name);
  const pieces = Array.from(source.matchAll(/\((W+)\) Tj/g), (m) => m[1]);
  expect(pieces.join('')).toBe(name);
});

function allCovers(note: string, mask = 15) {
  const cover = { selected: true, amount: 100000 };
  return riskPdfFields({
    risk_needs: {
      life_cover: { ...cover, selected: Boolean(mask & 1) },
      lump_sum_disability: { ...cover, selected: Boolean(mask & 2) },
      severe_illness: { ...cover, selected: Boolean(mask & 4) },
      income_protection: { selected: Boolean(mask & 8), amount_per_month: 8000 },
    },
    personal_details: {
      occupation: 'Teacher',
      income_gross_monthly: 48000,
      income_net_monthly: 37000,
      smoker_status: 'non-smoker',
      highest_qualification: 'matric',
      marital_status: 'married',
      spouse_income_monthly: 0,
    },
    health_disclosures: { has_conditions: true, selected_conditions: ['Asthma'], free_text: note },
  });
}
it.each(Array.from({ length: 15 }, (_, index) => index + 1))(
  'fits selected covers, zero spouse income and the final disclosure (risk selection %i)',
  async (mask) => {
    const bytes = render(allCovers('Managed', mask));
    expect((await PDFDocument.load(bytes.toString('base64'))).getPageCount()).toBe(1);
    const source = bytes.toString('latin1');
    expect(source.match(/\(Cover: /g)).toHaveLength(mask.toString(2).replaceAll('0', '').length);
    expect(source).toContain('(Spouse Monthly Income:) Tj');
    expect(source).toContain('(R0) Tj');
    expect(source).toContain('(Asthma, Managed) Tj');
  },
);
it('continues a long answer across readable pages and preserves the following field', async () => {
  const bytes = render([
    ...allCovers('W'.repeat(1800) + ' Last line'),
    { label: 'Final answer', value: 'End' },
  ]);
  const doc = await PDFDocument.load(bytes.toString('base64'));
  expect(doc.getPageCount()).toBeGreaterThan(1);
  const source = bytes.toString('latin1');
  const lines = Array.from(source.matchAll(/\((W+)(?: Last line)?\) Tj/g), (m) => m[1]);
  expect(lines.join('')).toHaveLength(1800);
  expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(30);
  expect(source).toContain('Last line) Tj');
  expect(source).toContain('(Final answer:) Tj');
  expect(source.match(/\(QUOTE REQUEST\) Tj/g)).toHaveLength(doc.getPageCount());
  expect(source.match(/Action Required:/g)).toHaveLength(1);
});
