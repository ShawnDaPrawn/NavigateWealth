/**
 * The schedule PDF: a landscape summary page, a page per section, and page
 * references that stay right when a long table runs onto another page.
 */
import { describe, expect, it } from 'vitest';
import { buildSchedulePdf, pdfText } from '../schedulePdf';
import type { Schedule, Table } from '../scheduleModel';

const table = (title: string, rows: number): Table => ({
  title,
  caption: `${rows} policies · R1,000 a month`,
  columns: [
    { label: 'Policy', width: 0.5 },
    { label: 'Premium a month', width: 0.5, align: 'right' },
  ],
  rows: Array.from({ length: rows }, (_, i) => [
    { text: `Provider ${i + 1}`, sub: `Policy ${i + 1}` },
    { text: 'R100', sub: 'R1 short', tone: 'short' as const },
  ]),
  foot: [[{ text: 'You hold' }, { text: 'R1,000' }]],
});

const schedule = (riskRows: number): Schedule => ({
  clientName: 'Thandi Mokoena',
  asAt: '16 Dec 2026, 09:14',
  band: [['Life cover', 'R3,000,000']],
  cards: [
    {
      title: 'Risk cover',
      section: 0,
      facts: [['Policies', '1']],
      verdict: { text: 'Not reviewed' },
    },
    {
      title: 'Retirement',
      section: 1,
      facts: [['Policies', '1']],
      verdict: { text: 'Shortfall', sub: 'Short.', tone: 'short' },
    },
  ],
  notes: ['Figures are as recorded.'],
  sections: [
    { title: 'Risk cover', tables: [table('Risk cover', riskRows)], notes: ['Recorded – as at.'] },
    { title: 'Retirement', tables: [table('Retirement policies', 2)], notes: [] },
  ],
  totals: {
    life: 3_000_000,
    disability: 0,
    severe: 0,
    incomeTemporary: 0,
    incomePermanent: 0,
    premiums: 0,
    retirement: 0,
    invested: 0,
  },
  fileName: 'Portfolio schedule 2026-12-16',
});

const text = (doc: Awaited<ReturnType<typeof buildSchedulePdf>>) => doc.output();

describe('schedule PDF', () => {
  it('draws a landscape summary, then a page per section, numbered', async () => {
    const doc = await buildSchedulePdf(schedule(3));
    expect(doc.getNumberOfPages()).toBe(3);
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(297, 0);
    const out = text(doc);
    expect(out).toContain('(Portfolio schedule · Summary · Page 1 of 3)');
    expect(out).toContain('(Portfolio schedule · Retirement · Page 3 of 3)');
    expect(out).toContain('(Page 2) Tj');
    expect(out).toContain('(Page 3) Tj');
    expect(out).toContain('/Subtype /Image');
  });

  it('keeps the summary’s page references right when a table runs over', async () => {
    const doc = await buildSchedulePdf(schedule(40));
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(3);
    const out = text(doc);
    // Retirement starts on the last page, wherever the risk table ended.
    expect(out).toContain(`(Page ${pages}) Tj`);
    expect(out).toContain('(Risk cover \\(continued\\)) Tj');
    expect(out).toContain(`(Portfolio schedule · Risk cover · Page 3 of ${pages})`);
  });

  it('keeps a name or an amount whose second line runs over several lines', async () => {
    const s = schedule(1);
    // Every width a column can have: the wrapping differs from one to the next.
    const second = 'R15,000 short, then R45,000 short, for the whole of 2026';
    s.sections[0].tables = Array.from({ length: 24 }, (_, i) => ({
      title: '',
      caption: '',
      columns: [
        { label: 'Policy', width: 0.08 + i * 0.01 },
        { label: 'Income', width: 0.08 + i * 0.01, align: 'right' as const },
      ],
      rows: [
        [
          { text: `Name${i}`, sub: second },
          { text: `Row${i}`, sub: second },
        ],
      ],
      foot: [
        [{ text: `Held${i}`, sub: second }, { text: 'R0' }],
        [{ text: 'Need' }, { text: `Need${i}`, sub: second, tone: 'short' as const }],
      ],
    }));
    const out = text(await buildSchedulePdf(s));
    const drawn = ['Name', 'Row', 'Held', 'Need'].flatMap((word) =>
      s.sections[0].tables.map((_, i) => `${word}${i}`),
    );
    expect(drawn.filter((word) => !out.includes(`(${word}) Tj`))).toEqual([]);
  });

  it('swaps characters the built-in fonts cannot draw', () => {
    expect(pdfText('Client’s – “cover”… R1')).toBe('Client\'s - "cover"... R1');
    // A minus sign, as the report's "less what you already have" line uses.
    expect(pdfText(`${String.fromCharCode(0x2212)}R200`)).toBe('-R200');
  });
});
