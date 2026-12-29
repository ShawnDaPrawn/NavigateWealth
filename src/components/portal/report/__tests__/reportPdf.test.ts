/**
 * The report PDF: portrait A4, a cover and a summary, a page per section, and
 * page numbers in the contents and the summary that follow a section onto the
 * page it really starts on.
 */
import { describe, expect, it } from 'vitest';
import { readPdfPages } from '@/test/pdfText';
import type { Report, Table } from '../reportModel';
import { buildReportPdf } from '../reportPdf';

const table = (title: string, rows: number): Table => ({
  title,
  caption: `${rows} policies`,
  columns: [
    { label: 'Policy', width: 0.6 },
    { label: 'Cover', width: 0.4, align: 'right' },
  ],
  rows: Array.from({ length: rows }, (_, i) => [
    { text: `Provider ${i + 1}`, sub: `Policy ${i + 1}` },
    { text: 'R100', sub: 'R1 short', tone: 'short' as const },
  ]),
  foot: [[{ text: 'You hold' }, { text: 'R1,000' }]],
});

const report = (protectionRows: number): Report => ({
  clientName: 'Thandi Mokoena',
  asAt: '16 Dec 2026, 09:14',
  day: '16 December 2026',
  adviser: 'Shawn Francisco',
  lastReviewed: '3 September 2026',
  cover: [
    { label: 'Net worth', value: 'R3,180,000' },
    {
      label: 'Life cover',
      value: 'R3,000,000',
      sub: 'R3,000,000 short of your need',
      tone: 'short',
    },
  ],
  glance: {
    points: [{ lead: 'Your net worth is R3,180,000.', text: 'You own R4,820,000.' }],
    about: ['It was put together the moment you downloaded it.'],
    caption: 'Measured against the needs analyses your adviser published',
    areas: [
      {
        area: 'Protection',
        status: { text: 'Shortfall', tone: 'short' },
        where: 'Short.',
        section: 'Protecting your family',
      },
      {
        area: 'Retirement',
        status: { text: 'Review', tone: 'warn' },
        where: 'On course.',
        section: 'Your retirement',
      },
      {
        area: 'Estate',
        status: { text: 'Not reviewed', tone: 'muted' },
        where: 'Not yet measured.',
      },
    ],
  },
  sections: [
    {
      title: 'Protecting your family',
      lead: 'What would be paid.',
      blocks: [
        { kind: 'stats', stats: [{ label: 'Life cover', value: 'R3,000,000' }] },
        { kind: 'table', table: table('Risk cover', protectionRows) },
        { kind: 'notes', notes: ['The policy contract decides what is paid – always.'] },
      ],
    },
    {
      title: 'Your retirement',
      lead: 'How far your savings go.',
      blocks: [
        {
          kind: 'bars',
          heading: 'On course for 75% of what your plan needs',
          bars: [
            { label: 'As you are', value: 75, text: 'R8,400,000', tone: 'short' },
            { label: 'What your plan needs', value: 100, text: 'R11,200,000' },
          ],
        },
        { kind: 'text', heading: 'Closing the gap', paragraphs: ['R1,850 more a month.'] },
        { kind: 'points', points: [{ lead: 'One.', text: 'Two.' }] },
      ],
    },
  ],
  fileName: 'Financial plan report 2026-12-16',
});

const out = (doc: Awaited<ReturnType<typeof buildReportPdf>>) => doc.output();

describe('report PDF', () => {
  it('draws a portrait cover and summary, then a numbered page per section', async () => {
    const doc = await buildReportPdf(report(3));
    expect(doc.getNumberOfPages()).toBe(4);
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(210, 0);
    const text = out(doc);
    expect(text).toContain('(Thandi Mokoena) Tj');
    expect(text).toContain('(Where your plan stands today, 16 December 2026.) Tj');
    expect(text).toContain('(Cover · Page 1 of 4) Tj');
    expect(text).toContain('(Your plan at a glance · Page 2 of 4) Tj');
    expect(text).toContain('(Your retirement · Page 4 of 4) Tj');
    expect(text).toContain('(SECTION 2) Tj');
    // An en dash, as the built-in fonts store it.
    expect(text).toContain('(The policy contract decides what is paid \u0096 always.) Tj');
  });

  it('numbers the contents and the plan areas by where each section really starts', async () => {
    const doc = await buildReportPdf(report(60));
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(4);
    const text = out(doc);
    // Protection runs over a page, so retirement starts later than page 4.
    expect(text).toContain(`(Your retirement · Page ${pages} of ${pages}) Tj`);
    expect(text).toContain(`(${pages}) Tj`);
    expect(text).toContain('(Protecting your family · Page 4 of');
  });

  it('leaves the notes under a short table on its page, however full that is', async () => {
    const cover = table('Cover held', 1);
    cover.rows[0][1] = { text: 'Life cover\nDisability\nSevere illness\nIncome protection' };
    for (let before = 10; before < 24; before += 1) {
      const made = report(before);
      made.sections[0].blocks = [
        { kind: 'table', table: table('Risk cover', before) },
        { kind: 'table', table: cover },
        { kind: 'notes', notes: ['The contract decides.', 'Cover at work is not counted.'] },
      ];
      const doc = await buildReportPdf(made);
      const pages = await readPdfPages(doc.output('arraybuffer'));
      expect(pages.find((page) => page.includes('The contract decides.'))).toContain('Cover held');
    }
  }, 30_000);
});
