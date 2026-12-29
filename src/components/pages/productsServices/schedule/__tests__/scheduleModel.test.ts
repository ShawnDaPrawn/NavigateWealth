/**
 * The portfolio schedule's content: which tables appear, what is counted, and
 * that a verdict or "your plan needs" appears only against a published analysis.
 */
import { describe, expect, it } from 'vitest';
import type { HomePlan, PlanArea } from '@/components/portal/home/homePlan';
import type { ProductHolding } from '../../../portfolio/api';
import { buildSchedule, type OverviewForSchedule, type Table } from '../scheduleModel';

const policy = (
  id: string,
  categoryId: string,
  data: Record<string, unknown>,
  providerName = 'Provider',
) => ({ id, providerName, categoryId, data, updatedAt: '2026-09-02T10:00:00Z' });

const area = (id: PlanArea['id'], over: Partial<PlanArea> = {}): PlanArea => ({
  id,
  title: id,
  subtitle: '',
  status: 'not-reviewed',
  headline: '',
  note: 'Not yet measured',
  monthly: 0,
  href: '',
  ...over,
});

const notReviewedPlan: HomePlan = {
  areas: [area('risk'), area('medical'), area('retirement'), area('investment'), area('estate')],
  reviewedCount: 0,
  state: 'none',
  retirement: { reviewed: false, saved: 0, monthlyIn: 0 },
  lifeCover: 0,
};

function overview(over: Partial<OverviewForSchedule> = {}): OverviewForSchedule {
  return {
    policiesByCategory: {
      risk: [
        policy(
          'life',
          'risk_planning',
          {
            risk_life_cover: 3_000_000,
            risk_disability: 2_000_000,
            risk_temporary_icb: 35_000,
            risk_monthly_premium: 1_480,
            risk_date_of_inception: '2019-03-01',
          },
          'Discovery',
        ),
        policy(
          'keyman',
          'risk_planning',
          {
            risk_life_cover: 5_000_000,
            risk_monthly_premium: 900,
            risk_policy_purpose: 'key_person',
          },
          'Liberty',
        ),
      ],
      employee: [
        policy(
          'group',
          'employee_benefits',
          { eb_group_life_cover: 3_420_000 },
          'Alexander Forbes',
        ),
      ],
      medical: [
        policy('med', 'medical_aid', { medical_aid_monthly_premium: 5_430 }, 'Discovery Health'),
      ],
      retirement: [
        policy(
          'ra',
          'retirement_pre',
          {
            retirement_fund_value: 1_310_000,
            retirement_monthly_contribution: 1_500,
            retirement_estimated_maturity_value: 6_900_000,
          },
          'Allan Gray',
        ),
        policy(
          'la',
          'retirement_post',
          {
            post_retirement_capital_value: 900_000,
            post_retirement_drawdown_amount: 12_000,
          },
          'Sygnia',
        ),
      ],
      investment: [
        policy(
          'tfsa',
          'investments_voluntary',
          {
            invest_current_value: 240_000,
            invest_monthly_contribution: 400,
          },
          'Allan Gray',
        ),
        policy(
          'lump',
          'investments_voluntary',
          {
            invest_current_value: 400_000,
            invest_monthly_contribution: 400_000,
          },
          'Old Mutual',
        ),
      ],
    },
    fnaResultsMap: {},
    fnaStatuses: [],
    ...over,
  };
}

const holdings: ProductHolding[] = [
  {
    id: 'life',
    category: 'life',
    provider: 'Discovery',
    product: 'Life Plan',
    policyNumber: '5100482217',
    value: 0,
    premium: 1480,
    status: 'Active',
  },
  {
    id: 'car',
    category: 'shortTerm',
    provider: 'Santam',
    product: 'Motor',
    policyNumber: 'ST-1',
    value: 0,
    premium: 1_200,
    status: 'Active',
    updatedAt: '2026-11-30T00:00:00Z',
  },
];

const now = new Date('2026-12-16T09:14:00');
const build = (over: Partial<Parameters<typeof buildSchedule>[0]> = {}) =>
  buildSchedule({
    clientName: 'Thandi Mokoena',
    now,
    overview: overview(),
    holdings,
    plan: notReviewedPlan,
    ...over,
  });

const table = (s: ReturnType<typeof build>, title: string): Table => {
  const found = s.sections.flatMap((x) => x.tables).find((t) => t.title === title);
  if (!found) throw new Error(`no table ${title}`);
  return found;
};
const column = (t: Table, label: string) => t.columns.findIndex((c) => c.label === label);

describe('portfolio schedule', () => {
  it('gives each kind of product its own table, on pages in the order the summary lists them', () => {
    const s = build();
    expect(s.sections.map((x) => x.title)).toEqual([
      'Risk cover and medical aid',
      'Retirement',
      'Investments',
    ]);
    expect(s.sections.map((x) => x.tables.map((t) => t.title))).toEqual([
      ['Risk cover', 'Medical aid'],
      ['Retirement policies'],
      ['Investment policies', 'Other policies'],
    ]);
    expect(s.cards.map((c) => [c.title, c.section])).toEqual([
      ['Risk cover', 0],
      ['Medical aid', 0],
      ['Retirement', 1],
      ['Investments', 2],
    ]);
    expect(s.asAt).toBe('16 Dec 2026, 09:14');
    expect(s.fileName).toBe('Portfolio schedule 2026-12-16');
  });

  it('counts the client’s own cover only: business cover and employer cover are shown, not counted', () => {
    const risk = table(build(), 'Risk cover');
    expect(risk.rows.map((r) => [r[0].text, r[0].sub])).toEqual([
      ['Discovery Life Plan', 'Policy 5100482217'],
      ['Liberty', 'Business cover'],
      ['Alexander Forbes', 'Through your employer'],
    ]);
    const life = column(risk, 'Life cover');
    expect(risk.rows[1][life]).toMatchObject({
      text: 'R5,000,000',
      sub: 'not counted',
      tone: 'muted',
    });
    expect(risk.rows[2][life]).toMatchObject({ text: 'R3,420,000', tone: 'muted' });
    const hold = risk.foot[0];
    expect(hold[life].text).toBe('R3,000,000');
    // The client pays for business cover, so its premium counts.
    expect(hold[column(risk, 'Premium a month')].text).toBe('R2,380');
    expect(risk.foot).toHaveLength(1);
  });

  it('shows what the plan needs only against a published risk analysis', () => {
    const published = build({
      overview: overview({
        fnaStatuses: [{ key: 'risk', status: 'published' }],
        fnaResultsMap: {
          risk: {
            finalNeeds: [
              { riskType: 'life', grossNeed: 6_000_000, netShortfall: 1_800_000 },
              { riskType: 'disability', grossNeed: 2_000_000, netShortfall: 0 },
            ],
          },
        },
      }),
    });
    const risk = table(published, 'Risk cover');
    const need = risk.foot[1];
    expect(need[0].text).toBe('Your plan needs');
    expect(need[column(risk, 'Life cover')]).toMatchObject({
      text: 'R6,000,000',
      sub: 'R1,800,000 short',
      tone: 'short',
    });
    expect(need[column(risk, 'Disability')]).toMatchObject({ sub: 'Covered', tone: 'covered' });

    // A draft analysis is not the plan.
    const draft = build({
      overview: overview({
        fnaStatuses: [{ key: 'risk', status: 'draft' }],
        fnaResultsMap: {
          risk: { finalNeeds: [{ riskType: 'life', grossNeed: 1, netShortfall: 1 }] },
        },
      }),
    });
    expect(table(draft, 'Risk cover').foot).toHaveLength(1);
  });

  it('says what each of the two income benefits pays and lacks, one after the other', () => {
    const cells = (
      held: Record<string, number>,
      temporary: [need: number, short: number],
      permanent: [need: number, short: number],
    ) => {
      const s = build({
        overview: overview({
          policiesByCategory: { risk: [policy('income', 'risk_planning', held, 'Discovery')] },
          fnaStatuses: [{ key: 'risk', status: 'published' }],
          fnaResultsMap: {
            risk: {
              finalNeeds: [
                {
                  riskType: 'incomeProtectionTemporary',
                  grossNeed: temporary[0],
                  netShortfall: temporary[1],
                },
                {
                  riskType: 'incomeProtectionPermanent',
                  grossNeed: permanent[0],
                  netShortfall: permanent[1],
                },
              ],
            },
          },
        }),
      });
      const risk = table(s, 'Risk cover');
      const income = column(risk, 'Income protection');
      expect(risk.rows[0][income]).toEqual(risk.foot[0][income]);
      return risk.foot.map((r) => r[income]);
    };
    const both = { risk_temporary_icb: 35_000, risk_permanent_icb: 18_000 };
    expect(cells(both, [35_000, 0], [30_000, 12_000])).toEqual([
      { text: 'R35,000', sub: 'a month, then R18,000' },
      { text: 'R35,000, then R30,000', sub: 'Covered, then R12,000 short', tone: 'short' },
    ]);
    // The same amounts are said once, never as their sum.
    const same = { risk_temporary_icb: 30_000, risk_permanent_icb: 30_000 };
    expect(cells(same, [45_000, 15_000], [45_000, 15_000])).toEqual([
      { text: 'R30,000', sub: 'a month' },
      { text: 'R45,000', sub: 'R15,000 short', tone: 'short' },
    ]);
    expect(cells(same, [30_000, 0], [30_000, 0])[1]).toEqual({
      text: 'R30,000',
      sub: 'Covered',
      tone: 'covered',
    });
  });

  it('lists every policy through an employer, even one with no fund value recorded yet', () => {
    const s = build({
      overview: overview({
        policiesByCategory: {
          employee: [
            policy(
              'paying',
              'employee_benefits',
              { eb_retirement_contribution_employee: 1_200 },
              'Old Mutual',
            ),
            policy('bare', 'employee_benefits', {}, 'Momentum'),
          ],
        },
      }),
    });
    const ret = table(s, 'Retirement policies');
    expect(ret.rows.map((r) => [r[0].text, r[0].sub])).toEqual([
      ['Old Mutual', 'Through your employer'],
      ['Momentum', 'Through your employer'],
    ]);
  });

  it('never calls an annuity’s income, or a lump sum, something the client pays each month', () => {
    const s = build();
    const ret = table(s, 'Retirement policies');
    const pay = column(ret, 'You pay a month');
    expect(ret.rows[1][pay]).toEqual({ text: 'R12,000', sub: 'paid to you a month' });
    expect(ret.foot[0][pay].text).toBe('R1,500');
    expect(ret.foot[0][column(ret, 'Value today')].text).toBe('R2,210,000');

    const inv = table(s, 'Investment policies');
    const invPay = column(inv, 'You pay a month');
    expect(inv.rows[1][invPay]).toMatchObject({ text: 'None', sub: 'Lump sum' });
    expect(inv.foot[0][invPay].text).toBe('R400');

    // Band: invested is retirement plus investments; the monthly total adds every table.
    expect(Object.fromEntries(s.band)).toMatchObject({
      'Life cover': 'R3,000,000',
      'Income protection': 'R35,000 pm',
      Invested: 'R2,850,000',
      // risk 2,380 + medical 5,430 + retirement 1,500 + investments 400 + short-term 1,200
      'You pay a month': 'R10,910',
    });
    // The same totals, as numbers, for the client report.
    expect(s.totals).toEqual({
      life: 3_000_000,
      disability: 2_000_000,
      severe: 0,
      incomeTemporary: 35_000,
      incomePermanent: 0,
      premiums: 10_910,
      retirement: 2_210_000,
      invested: 2_850_000,
    });
  });

  it('lists short-term and other policies no area covers', () => {
    const other = table(build(), 'Other policies');
    expect(other.rows).toEqual([
      [
        { text: 'Santam Motor', sub: 'Policy ST-1' },
        { text: 'Short-term insurance' },
        { text: '–', tone: 'muted' },
        { text: 'R1,200', sub: undefined },
        { text: '30 Nov 2026' },
      ],
    ]);
  });

  it('gives no verdict where the practice has not reviewed, and the analysis’s where it has', () => {
    expect(build().cards[0].verdict).toEqual({
      text: 'Not reviewed',
      sub: 'Not yet measured.',
      tone: 'muted',
    });

    const plan: HomePlan = {
      ...notReviewedPlan,
      areas: notReviewedPlan.areas.map((a) =>
        a.id === 'risk'
          ? {
              ...a,
              status: 'shortfall',
              headline: 'Life cover R3,000,000',
              against: 'of R6,000,000 needed',
              note: undefined,
            }
          : a,
      ),
      lastReviewedAt: '2026-09-03T00:00:00Z',
    };
    const s = build({ plan });
    expect(s.cards[0].verdict).toEqual({
      text: 'Shortfall',
      sub: 'Life cover R3,000,000 of R6,000,000 needed.',
      tone: 'short',
    });
    expect(s.notes[2]).toContain('3 Sep 2026');
  });

  it('leaves out a page the client holds nothing for', () => {
    const s = build({
      overview: overview({
        policiesByCategory: { medical: overview().policiesByCategory.medical },
      }),
      holdings: [],
    });
    expect(s.sections.map((x) => x.title)).toEqual(['Medical aid']);
    expect(s.cards.map((c) => c.title)).toEqual(['Medical aid']);
  });
});
