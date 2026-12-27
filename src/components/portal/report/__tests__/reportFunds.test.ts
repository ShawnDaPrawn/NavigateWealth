/**
 * The report's funds page: each policy's funds as its fund table records
 * them, returns and mix from the fund library fetched at download, and an
 * honest page when the library cannot be reached.
 */
import { describe, expect, it } from 'vitest';
import type { HomePlan } from '@/components/portal/home/homePlan';
import type { Fund } from '@/shared/funds/fund';
import { fundsPage, heldFundIds } from '../reportFunds';
import { buildReport } from '../reportModel';
import type { Block, OverviewForReport, Table } from '../reportTypes';

const fund = (id: string, over: Partial<Fund> = {}): Fund => ({
  id,
  name: `Fund ${id}`,
  manager: 'M',
  asisaCategory: 'SA Multi-Asset High Equity',
  isin: null,
  shareClass: null,
  currency: 'ZAR',
  inceptionDate: null,
  mix: { equity: 60, bonds: 20, property: 5, cash: 10, other: 5 },
  offshore: 30,
  annualCost: 1.2,
  factSheetDate: '2026-11-30',
  factSheetUrl: null,
  returns: { y1: 12.4, y3: 9.1, y5: -1.25, y10: null, si: null },
  archived: false,
  onWebsite: false,
  factSheetCheck: null,
  updatedAt: '2026-12-01T00:00:00Z',
  ...over,
});

const policy = (id: string, providerName: string, data: Record<string, unknown>) => ({
  id,
  providerName,
  categoryId: 'retirement_pre',
  data,
  updatedAt: '2026-12-01T00:00:00Z',
});

const overview = (): OverviewForReport => ({
  policiesByCategory: {
    retirement: [
      policy('ra', 'Allan Gray', {
        retirement_fund_value: 1_000_000,
        ra_funds: {
          asAt: '2026-11-30',
          holdings: [
            { fundId: 'f1', name: 'Saved name f1', value: 250_000, contribution: 30 },
            { fundId: 'f2', name: 'Saved name f2', value: 750_000, contribution: 70 },
          ],
        },
      }),
    ],
    investment: [
      policy('tfsa', 'Satrix', {
        invest_funds: {
          asAt: null,
          holdings: [
            { fundId: 'f2', name: 'Saved name f2', value: 100_000, contribution: 100 },
            { fundId: null, name: 'A fund the library lacks', value: 100_000, contribution: null },
          ],
        },
      }),
    ],
    risk: [policy('life', 'Discovery', { risk_life_cover: 3_000_000 })],
  } as never,
  fnaResultsMap: {},
  fnaStatuses: [],
  netWorth: 0,
  totalAssets: 0,
  totalLiabilities: 0,
  totalAllPremiums: 0,
});

const library = new Map([
  ['f1', fund('f1', { name: 'Allan Gray Balanced', factSheetDate: '2026-10-31' })],
  [
    'f2',
    fund('f2', {
      name: 'Coronation Global Optimum',
      mix: { equity: 80, bonds: 10, property: 0, cash: 10, other: 0 },
    }),
  ],
]);

const tables = (blocks: Block[] | undefined): Table[] =>
  (blocks ?? []).flatMap((b) => (b.kind === 'table' ? [b.table] : []));
const notes = (blocks: Block[] | undefined): string =>
  (blocks ?? []).flatMap((b) => (b.kind === 'notes' ? b.notes : [])).join('\n');

describe('the funds page', () => {
  it('lists each policy’s funds, largest first, with returns from the library', () => {
    const page = fundsPage(overview(), [], library)!;
    const [ra, tfsa] = tables(page.blocks);
    expect(ra.title).toBe('Allan Gray');
    expect(ra.caption).toBe('Values at 30 Nov 2026');
    expect(ra.rows.map((r) => r.map((c) => c.text))).toEqual([
      ['Coronation Global Optimum', 'R750,000', '12.4%', '9.1%', '-1.3%'],
      ['Allan Gray Balanced', 'R250,000', '12.4%', '9.1%', '-1.3%'],
    ]);
    expect(ra.rows[0][4].tone).toBe('short');
    expect(ra.foot[0][1].text).toBe('R1,000,000');
    // A fund the library does not hold is listed under its saved name, with no figures.
    expect(tfsa.rows[1].map((c) => c.text)).toEqual([
      'A fund the library lacks',
      'R100,000',
      '–',
      '–',
      '–',
    ]);
    expect(notes(page.blocks)).toContain('latest fact sheet (31 Oct 2026 to 30 Nov 2026)');
  });

  it('shows where the money is invested looking through the funds, and how much of it the mix covers', () => {
    const page = fundsPage(overview(), [], library)!;
    const bars = page.blocks.find((b) => b.kind === 'bars');
    expect(bars?.kind === 'bars' && bars.caption).toBe(
      'Across the funds that make up 92% of the value; the rest are not in the fund library',
    );
    // 250k at 60% equity and 850k at 80%: 75.5% equity.
    expect(bars?.kind === 'bars' && bars.bars.map((b) => [b.label, b.text])).toEqual([
      ['Equity', '75%'],
      ['Bonds', '12%'],
      ['Property', '1%'],
      ['Cash', '10%'],
      ['Other', '1%'],
    ]);
  });

  it('still lists the funds when the library cannot be reached, and says why the figures are missing', () => {
    const page = fundsPage(overview(), [], null)!;
    expect(page.blocks.some((b) => b.kind === 'bars')).toBe(false);
    expect(tables(page.blocks)[0].rows[0].map((c) => c.text)).toEqual([
      'Saved name f2',
      'R750,000',
      '–',
      '–',
      '–',
    ]);
    expect(notes(page.blocks)).toContain('The fund library could not be reached');
  });

  it('is left out when no policy records its funds, and asks the library only for funds held', () => {
    const none = {
      ...overview(),
      policiesByCategory: { risk: overview().policiesByCategory.risk },
    };
    expect(fundsPage(none, [], library)).toBeNull();
    expect(heldFundIds(none)).toEqual([]);
    expect(heldFundIds(overview())).toEqual(['f1', 'f2']);
  });
});

describe('in the report', () => {
  const plan = {
    areas: [],
    reviewedCount: 0,
    state: 'none',
    retirement: { reviewed: false, saved: 0, monthlyIn: 0 },
    lifeCover: 0,
  } as unknown as HomePlan;
  const build = (over: Partial<Parameters<typeof buildReport>[0]> = {}) =>
    buildReport({
      clientName: 'Thandi Mokoena',
      now: new Date('2026-12-16T08:00:00'),
      overview: overview(),
      holdings: [],
      plan,
      ...over,
    });

  it('puts the funds after everything you hold, and names the fact sheets as a source', () => {
    const report = build({ funds: library });
    const titles = report.sections.map((s) => s.title);
    expect(titles.indexOf('Your funds')).toBe(titles.indexOf('Everything you hold') + 1);
    const sources = tables(report.sections.at(-1)?.blocks)[0];
    expect(sources.rows.find((r) => r[0].text === 'Fund returns and asset mix')?.[2].text).toBe(
      '31 Oct 2026 to 30 Nov 2026',
    );
    expect(build({ funds: null }).sections.at(-1)?.blocks).toBeDefined();
    const unreached = tables(build({ funds: null }).sections.at(-1)?.blocks)[0];
    expect(unreached.rows.find((r) => r[0].text === 'Fund returns and asset mix')?.[2].text).toBe(
      'Could not be reached',
    );
  });

  it('says on the summary what is waiting for the client', () => {
    const report = build({
      waiting: [
        { kind: 'Sign', title: 'Record of advice' },
        { kind: 'In progress', title: 'Beneficiary change on your Discovery Life' },
      ],
    });
    expect(report.glance.points).toContainEqual({
      lead: '2 things are waiting for you:',
      text: 'Record of advice (to sign) and Beneficiary change on your Discovery Life (in progress).',
    });
    expect(build().glance.points.some((p) => p.lead.includes('waiting'))).toBe(false);
  });

  it('names at most three waiting items on the summary, so a long list cannot run off the page', () => {
    // The summary page is drawn without page breaks; Home can pass 20+ items.
    const waiting = Array.from({ length: 23 }, (_, i) => ({
      kind: 'In progress' as const,
      title: `Request ${i + 1}`,
    }));
    const point = build({ waiting }).glance.points.find((p) => p.lead.includes('waiting'));
    expect(point).toEqual({
      lead: '23 things are waiting for you:',
      text: 'Request 1 (in progress), Request 2 (in progress), Request 3 (in progress) and 20 more, listed on your Home page.',
    });
  });
});
