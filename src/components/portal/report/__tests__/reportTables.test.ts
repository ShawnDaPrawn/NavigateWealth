/**
 * The schedule's landscape tables, narrowed to four columns for the report's
 * portrait pages. Found looking at the report: eight columns on a portrait
 * page broke figures over two lines ("R3,000,00" / "0").
 */
import { describe, expect, it } from 'vitest';
import { portraitTable } from '../reportTables';
import type { Table } from '../reportTypes';

const risk: Table = {
  title: 'Risk cover',
  caption: '2 policies · R2,380 a month',
  columns: [
    { label: 'Policy', width: 0.22 },
    { label: 'Started', width: 0.1 },
    { label: 'Life cover', width: 0.12, align: 'right' },
    { label: 'Disability', width: 0.12, align: 'right' },
    { label: 'Severe illness', width: 0.12, align: 'right' },
    { label: 'Income protection', width: 0.12, align: 'right' },
    { label: 'Premium a month', width: 0.1, align: 'right' },
    { label: 'Updated', width: 0.1 },
  ],
  rows: [
    [
      { text: 'Discovery Life Plan', sub: 'Policy 1' },
      { text: '1 Mar 2019' },
      { text: 'R3,000,000' },
      { text: 'R2,000,000' },
      { text: '–', tone: 'muted' },
      { text: 'R35,000', sub: 'a month' },
      { text: 'R1,480' },
      { text: '2 Sep 2026' },
    ],
    [
      { text: 'Liberty', sub: 'Business cover' },
      { text: '–' },
      { text: 'R5,000,000', sub: 'not counted', tone: 'muted' },
      { text: '–', tone: 'muted' },
      { text: '–', tone: 'muted' },
      { text: '–', tone: 'muted' },
      { text: 'R900' },
      { text: '2 Sep 2026' },
    ],
  ],
  foot: [
    [
      { text: 'You hold' },
      { text: '' },
      { text: 'R3,000,000' },
      { text: '–' },
      { text: '–' },
      { text: '–' },
      { text: 'R2,380' },
      { text: '' },
    ],
    [
      { text: 'Your plan needs' },
      { text: '' },
      { text: 'R6,000,000' },
      { text: '' },
      { text: '' },
      { text: '' },
      { text: '' },
      { text: '' },
    ],
  ],
};

describe('portraitTable', () => {
  it('folds the cover columns into one, carrying every figure over as the schedule has it', () => {
    const t = portraitTable(risk);
    expect(t.columns.map((c) => c.label)).toEqual([
      'Policy',
      'Cover',
      'You pay a month',
      'Updated',
    ]);
    expect(t.columns.reduce((s, c) => s + c.width, 0)).toBeCloseTo(1);
    expect(t.rows[0].map((c) => c.text)).toEqual([
      'Discovery Life Plan',
      'Life cover R3,000,000\nDisability R2,000,000\nIncome protection R35,000 a month',
      'R1,480',
      '2 Sep 2026',
    ]);
    // Business cover stays marked as not counted, and muted.
    expect(t.rows[1][1]).toEqual({ text: 'Life cover R5,000,000 not counted', tone: 'muted' });
    // The total the client holds; the need is set out on the section's own page.
    expect(t.foot.map((r) => r[0].text)).toEqual(['You hold']);
    expect(t.foot[0][2].text).toBe('R2,380');
  });

  it('keeps a single value column as it is, and leaves a table it does not know alone', () => {
    const value: Table = {
      title: 'Retirement policies',
      caption: '',
      columns: [
        { label: 'Policy', width: 0.5 },
        { label: 'Value today', width: 0.2 },
        { label: 'You pay a month', width: 0.2 },
        { label: 'Updated', width: 0.1 },
      ],
      rows: [
        [
          { text: 'RA' },
          { text: 'R1,310,000' },
          { text: 'R12,000', sub: 'paid to you a month' },
          { text: '2 Dec 2026' },
        ],
      ],
      foot: [],
    };
    expect(portraitTable(value).rows[0][2]).toEqual({
      text: 'R12,000',
      sub: 'paid to you a month',
    });
    const other = { ...value, title: 'Something else' };
    expect(portraitTable(other)).toBe(other);
  });
});
