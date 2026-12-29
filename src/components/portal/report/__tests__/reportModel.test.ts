/**
 * The client report's content: which pages it has, that every need, gap and
 * verdict comes from a published analysis, and that its figures are the
 * schedule's and the plan's.
 */
import { describe, expect, it } from 'vitest';
import type { HomePlan, PlanArea } from '@/components/portal/home/homePlan';
import type { ProductHolding } from '../../../pages/portfolio/api';
import { buildReport, type Block, type OverviewForReport, type ReportPage } from '../reportModel';

const policy = (
  id: string,
  categoryId: string,
  data: Record<string, unknown>,
  providerName = 'P',
) => ({
  id,
  providerName,
  categoryId,
  data,
  updatedAt: '2026-09-02T10:00:00Z',
});

const area = (id: PlanArea['id'], over: Partial<PlanArea> = {}): PlanArea => ({
  id,
  title: {
    risk: 'Protection',
    medical: 'Medical aid',
    retirement: 'Retirement',
    investment: 'Investments',
    estate: 'Estate',
  }[id],
  subtitle: '',
  status: 'not-reviewed',
  headline: 'You hold 1 policy',
  note: 'Not yet measured',
  monthly: 0,
  href: '',
  ...over,
});

const notReviewed: HomePlan = {
  areas: [area('risk'), area('medical'), area('retirement'), area('investment'), area('estate')],
  reviewedCount: 0,
  state: 'none',
  retirement: { reviewed: false, saved: 1_310_000, monthlyIn: 1_500 },
  lifeCover: 3_000_000,
};

const reviewed: HomePlan = {
  ...notReviewed,
  areas: [
    area('risk', {
      status: 'shortfall',
      headline: 'Life cover R3,000,000',
      against: 'of R6,000,000 needed',
      note: undefined,
    }),
    area('medical', {
      status: 'on-track',
      headline: 'Classic Saver',
      against: 'meets your plan',
      note: undefined,
    }),
    area('retirement', {
      status: 'review',
      headline: 'On course for R8,400,000',
      against: 'of R11,200,000 needed',
      note: undefined,
    }),
    area('investment'),
    area('estate'),
  ],
  reviewedCount: 3,
  state: 'partial',
  lastReviewedAt: '2026-09-03T08:00:00Z',
  retirement: {
    reviewed: true,
    saved: 1_310_000,
    monthlyIn: 1_500,
    projected: 8_400_000,
    required: 11_200_000,
    extraMonthly: 1_850,
  },
};

const riskFna = {
  finalNeeds: [
    { riskType: 'life', grossNeed: 6_000_000, netShortfall: 3_000_000 },
    { riskType: 'disability', grossNeed: 2_400_000, netShortfall: 400_000 },
    { riskType: 'severeIllness', grossNeed: 0, netShortfall: 0 },
  ],
  calculations: {
    life: {
      immediateCapital: {
        outstandingDebt: 1_640_000,
        funeralFinalExpenses: 0,
        estateCosts: 200_000,
        total: 1_840_000,
      },
      incomeReplacementCapital: {
        netAnnualIncome: 0,
        incomeMultiple: 0,
        total: 3_400_000,
        provisionTerm: 15,
      },
      educationCapital: { perDependant: [], total: 760_000 },
      grossNeed: 6_000_000,
    },
  },
};

function overview(over: Partial<OverviewForReport> = {}): OverviewForReport {
  return {
    policiesByCategory: {
      risk: [
        policy('life', 'risk_planning', {
          risk_life_cover: 3_000_000,
          risk_disability: 2_000_000,
          risk_monthly_premium: 1_480,
        }),
      ],
      retirement: [
        policy('ra', 'retirement_pre', {
          retirement_fund_value: 1_310_000,
          retirement_monthly_contribution: 1_500,
        }),
      ],
    },
    fnaResultsMap: {},
    fnaStatuses: [],
    netWorth: 3_180_000,
    totalAssets: 4_820_000,
    totalLiabilities: 1_640_000,
    totalAllPremiums: 2_980,
    ...over,
  };
}

const published = overview({
  fnaStatuses: [
    { key: 'risk', status: 'published', publishedAt: '2026-09-03T08:00:00Z' },
    { key: 'retirement', status: 'published', publishedAt: '2026-09-03T08:00:00Z' },
  ],
  fnaResultsMap: { risk: riskFna },
});

const holdings: ProductHolding[] = [
  {
    id: 'life',
    category: 'life',
    provider: 'Discovery',
    product: 'Life Plan',
    policyNumber: '1',
    value: 0,
    premium: 1_480,
    status: 'Active',
    updatedAt: '2026-09-02T10:00:00Z',
  },
  {
    id: 'ra',
    category: 'retirement',
    provider: 'Allan Gray',
    product: 'RA',
    policyNumber: '2',
    value: 1_310_000,
    premium: 1_500,
    status: 'Active',
    updatedAt: '2026-12-14T10:00:00Z',
  },
];

const now = new Date('2026-12-16T09:14:00');
const build = (o: OverviewForReport, plan: HomePlan) =>
  buildReport({
    clientName: 'Thandi Mokoena',
    now,
    overview: o,
    holdings,
    plan,
    adviser: 'Shawn Francisco',
  });

const page = (pages: ReportPage[], title: string) => {
  const p = pages.find((x) => x.title === title);
  if (!p) throw new Error(`no page ${title}`);
  return p;
};
const blocks = <K extends Block['kind']>(p: ReportPage, kind: K) =>
  p.blocks.filter((b): b is Extract<Block, { kind: K }> => b.kind === kind);
const words = (p: ReportPage) => JSON.stringify(p.blocks);

describe('client report', () => {
  it('is dated to the minute it was downloaded and has a page per section it can fill', () => {
    const r = build(published, reviewed);
    expect(r.asAt).toBe('16 Dec 2026, 09:14');
    expect(r.day).toBe('16 December 2026');
    expect(r.fileName).toBe('Financial plan report 2026-12-16');
    expect(r.adviser).toBe('Shawn Francisco');
    expect(r.lastReviewed).toBe('3 September 2026');
    expect(r.sections.map((s) => s.title)).toEqual([
      'Protecting your family',
      'Your retirement',
      'Everything you hold',
      'Where the figures come from',
    ]);
  });

  it('measures cover against the published risk analysis, with how the life need was worked out', () => {
    const p = page(build(published, reviewed).sections, 'Protecting your family');
    const [needs, breakdown] = blocks(p, 'table').map((b) => b.table);
    expect(needs.caption).toBe('Risk needs analysis, published 03 Sep 2026');
    expect(needs.rows[0].map((c) => c.text)).toEqual([
      'Life cover',
      'R3,000,000',
      'R6,000,000',
      'R3,000,000 short',
    ]);
    expect(needs.rows[0][3].tone).toBe('short');
    // No need set for severe illness: nothing is claimed.
    expect(needs.rows[1].slice(2).map((c) => c.text)).toEqual(['–', '–']);
    expect(breakdown.rows.map((r) => r[0].text)).toEqual([
      'To pay off what you owe',
      'For estate costs',
      'To replace your income for 15 years',
      'For your children’s education',
    ]);
    expect(breakdown.foot[0][1].text).toBe('R6,000,000');
  });

  it('shows cover held and no need where no risk analysis is published, even if a draft exists', () => {
    const draft = overview({
      fnaStatuses: [{ key: 'risk', status: 'draft' }],
      fnaResultsMap: { risk: riskFna },
    });
    const r = build(draft, notReviewed);
    const p = page(r.sections, 'Protecting your family');
    expect(words(p)).not.toContain('R6,000,000');
    expect(words(p)).toContain('has not published a risk needs analysis');
    expect(blocks(p, 'stats')[0].stats[0]).toEqual({ label: 'Life cover', value: 'R3,000,000' });
    expect(r.cover[1]).toMatchObject({
      label: 'Life cover',
      sub: 'Not yet measured against a need',
    });
  });

  it('takes the retirement gap and what closes it from the published analysis only', () => {
    const r = build(published, reviewed);
    const p = page(r.sections, 'Your retirement');
    expect(blocks(p, 'stats')[0].stats.map((s) => [s.label, s.value])).toEqual([
      ['Saved today', 'R1,310,000'],
      ['On course for', 'R8,400,000'],
      ['Your plan needs', 'R11,200,000'],
      ['Gap', 'R2,800,000'],
    ]);
    expect(blocks(p, 'bars')[0].heading).toBe('On course for 75% of what your plan needs');
    expect(words(p)).toContain('R1,850 more a month');
    expect(r.cover[2]).toMatchObject({ value: '75% on course', tone: 'short' });

    const unreviewed = page(build(overview(), notReviewed).sections, 'Your retirement');
    expect(blocks(unreviewed, 'bars')).toHaveLength(0);
    expect(words(unreviewed)).toContain('has not published a retirement needs analysis');
  });

  it('keeps a reviewed client whose savings project to nothing in the reviewed branch', () => {
    const r = build(published, {
      ...reviewed,
      retirement: {
        ...reviewed.retirement,
        projected: 0,
        required: 5_000_000,
        extraMonthly: 9_000,
      },
    });
    const p = page(r.sections, 'Your retirement');
    expect(words(p)).not.toContain('has not published a retirement needs analysis');
    expect(blocks(p, 'stats')[0].stats.map((s) => [s.label, s.value])).toEqual([
      ['Saved today', 'R1,310,000'],
      ['On course for', 'R0'],
      ['Your plan needs', 'R5,000,000'],
      ['Gap', 'R5,000,000'],
    ]);
    expect(words(p)).toContain('R9,000 more a month');
    expect(r.cover[2]).toMatchObject({ value: '0% on course', tone: 'short' });

    // Nothing needed: on course, with no share worked out of zero.
    const none = build(published, {
      ...reviewed,
      retirement: { ...reviewed.retirement, projected: 200_000, required: 0, extraMonthly: 0 },
    });
    const q = page(none.sections, 'Your retirement');
    expect(words(q)).not.toMatch(/NaN|Infinity/);
    expect(none.cover[2]).toMatchObject({ value: '100% on course', tone: 'covered' });
  });

  it('never says on course while the analysis still shows a gap', () => {
    // At retirement age no monthly amount can close a gap, so there is none to
    // name; and 99.6% of the need is not all of it.
    const r = build(published, {
      ...reviewed,
      retirement: {
        ...reviewed.retirement,
        projected: 9_960_000,
        required: 10_000_000,
        extraMonthly: 0,
      },
    });
    expect(r.cover[2]).toMatchObject({
      value: '99% on course',
      sub: 'R40,000 short of what your plan needs',
      tone: 'short',
    });
    expect(blocks(page(r.sections, 'Your retirement'), 'bars')[0].heading).toBe(
      'On course for 99% of what your plan needs',
    );
  });

  it('gives the temporary and the permanent income need a line each, never their sum', () => {
    const o = overview({
      fnaStatuses: [{ key: 'risk', status: 'published', publishedAt: '2026-09-03T08:00:00Z' }],
      fnaResultsMap: {
        risk: {
          finalNeeds: [
            { riskType: 'incomeProtectionTemporary', grossNeed: 35_000, netShortfall: 0 },
            { riskType: 'incomeProtectionPermanent', grossNeed: 30_000, netShortfall: 12_000 },
          ],
        },
      },
    });
    const p = page(build(o, reviewed).sections, 'Protecting your family');
    const needs = blocks(p, 'table')[0].table;
    const line = (label: string) =>
      needs.rows.find((row) => row[0].text === label)?.map((cell) => cell.text);
    expect(line('Income protection, temporary')?.slice(2)).toEqual(['R35,000 pm', 'Covered']);
    expect(line('Income protection, permanent')?.slice(2)).toEqual([
      'R30,000 pm',
      'R12,000 pm short',
    ]);
    expect(line('Income protection')).toBeUndefined();
  });

  it('says which cover a shortfall counts, and which not yet', () => {
    // A change to an older policy is not counted, so the difference need not
    // be what the client holds today less what the plan needs.
    const notes = (o: OverviewForReport, plan: HomePlan) =>
      blocks(page(build(o, plan).sections, 'Protecting your family'), 'notes').flatMap(
        (b) => b.notes,
      );
    expect(notes(published, reviewed)).toContain(
      'What your plan needs comes from your published needs analysis. The difference counts policies added since then. A change to an older policy, or one that has ended, counts once your adviser reviews the analysis.',
    );
    expect(notes(overview(), notReviewed).join(' ')).not.toContain('published needs analysis');
  });

  it('sums up the plan on page 2 from the plan Home shows, pointing each area to its page', () => {
    const g = build(published, reviewed).glance;
    expect(g.points.map((p) => p.lead)).toEqual([
      'Your net worth is R3,180,000.',
      '1 of the 3 plan areas your adviser has reviewed is on track:',
      'Your life cover is R3,000,000 short',
      'Your retirement savings are on course for 75%',
    ]);
    expect(g.points[1].text).toBe('medical aid.');
    expect(g.caption).toContain('3 September 2026');
    expect(g.areas.map((a) => [a.area, a.status.text, a.section])).toEqual([
      ['Protection', 'Shortfall', 'Protecting your family'],
      ['Medical aid', 'On track', 'Protecting your family'],
      ['Retirement', 'Review', 'Your retirement'],
      ['Investments', 'Not reviewed', undefined],
      ['Estate', 'Not reviewed', undefined],
    ]);
    expect(g.about[1]).toContain('Nothing in it is new advice');
  });

  // Found looking at a downloaded report: "1 of the 1 plan areas ... is on track".
  it('words the count of areas on track naturally for one area, all of them and none', () => {
    const only = (status: PlanArea['status'], count: number): HomePlan => ({
      ...notReviewed,
      areas: notReviewed.areas.map((a, i) =>
        i < count ? { ...a, status, against: 'of R1 needed', note: undefined } : a,
      ),
    });
    const lead = (plan: HomePlan) => build(overview(), plan).glance.points[1].lead;
    expect(lead(only('on-track', 1))).toBe('The plan area your adviser has reviewed is on track:');
    expect(lead(only('on-track', 3))).toBe(
      'All 3 plan areas your adviser has reviewed are on track:',
    );
    expect(lead(only('shortfall', 1))).toBe(
      'The plan area your adviser has reviewed is not on track yet.',
    );
    expect(lead(only('review', 2))).toBe(
      'None of the 2 plan areas your adviser has reviewed is on track yet.',
    );
  });

  it('says plainly when the adviser has reviewed nothing yet', () => {
    const r = build(overview(), notReviewed);
    expect(r.glance.points[1].lead).toBe('Your adviser has not reviewed your plan yet.');
    expect(r.glance.caption).toBe('No needs analysis has been published yet');
    expect(r.lastReviewed).toBeUndefined();
  });

  it('lists every policy as the schedule does, and where each figure comes from', () => {
    const r = build(published, reviewed);
    const held = page(r.sections, 'Everything you hold');
    expect(blocks(held, 'table').map((b) => b.table.title)).toEqual([
      'Risk cover',
      'Retirement policies',
    ]);
    const sources = blocks(page(r.sections, 'Where the figures come from'), 'table')[0].table;
    expect(sources.rows[0][2].text).toBe('02 Sep 2026 to 14 Dec 2026');
    expect(sources.rows[1][2].text).toBe('Published 03 Sep 2026');
    expect(sources.rows[2][2]).toEqual({ text: 'Not published yet', tone: 'muted' });
  });

  it('leaves out a section the client has nothing for', () => {
    const onlyRetirement = overview({
      policiesByCategory: { retirement: overview().policiesByCategory.retirement },
    });
    const r = build(onlyRetirement, notReviewed);
    expect(r.sections.map((s) => s.title)).toEqual([
      'Your retirement',
      'Everything you hold',
      'Where the figures come from',
    ]);
    // An area with nothing on any page points nowhere.
    expect(r.glance.areas.map((a) => a.section)).toEqual([
      undefined,
      undefined,
      'Your retirement',
      undefined,
      undefined,
    ]);
  });
});
