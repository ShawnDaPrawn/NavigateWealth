/**
 * The portfolio schedule: every policy the client holds through Navigate
 * Wealth, one table per kind of product, as the practice holds it at the
 * moment the client downloads it.
 *
 * Pure. It reads the same normalised policies, published analyses and plan
 * that Home and Policies read, so the schedule cannot disagree with them: the
 * totals follow the overview's rules (business cover and cover through an
 * employer are shown but not counted), and a verdict or "your plan needs" row
 * appears only against a published needs analysis. `schedulePdf.ts` draws it.
 */
import { format } from 'date-fns';
import { isBusinessPurpose, RISK_POLICY_PURPOSE_KEY } from '@/shared/policyPurpose';
import {
  extractRiskFinalNeeds,
  incomeBenefit,
  type OverviewPolicy as Policy,
} from '../../../admin/modules/client-management';
import type { PlanAreaId } from '@/components/portal/home/homePlan';
import { PLAN_STATUS_LABEL } from '@/components/portal/home/homePlan';
import {
  OTHER_BUCKETS,
  amount,
  day,
  investmentTable,
  medicalTable,
  money,
  otherTable,
  retirementTable,
  riskTable,
} from './scheduleTables';
import type { Card, Cell, Schedule, ScheduleInput, Section, Table, Tone } from './scheduleTypes';

export type * from './scheduleTypes';
export { day } from './scheduleTables';

// ── The schedule ────────────────────────────────────────────────────────────

const RECORDED =
  'Figures are as Navigate Wealth last recorded them from each provider, on the date in the Updated column. The policy contract decides what is paid.';

export function buildSchedule(input: ScheduleInput): Schedule {
  const { overview, plan, now } = input;
  const byId = new Map(input.holdings.map((h) => [h.id, h]));
  const pols = (bucket: string) => overview.policiesByCategory[bucket] ?? [];
  const published = (key: string) =>
    overview.fnaStatuses.some((f) => f.key === key && f.status === 'published');

  const isBusiness = (p: Policy) =>
    isBusinessPurpose(p.data?.[RISK_POLICY_PURPOSE_KEY] ?? p.data?.rp_purpose);
  const riskAll = pols('risk');
  const employee = pols('employee');
  const hasGroupRisk = (p: Policy) =>
    amount(p, 'eb_group_life_cover', 'eb_group_disability', 'eb_group_ip_monthly') > 0;
  const hasGroupRetirement = (p: Policy) =>
    amount(
      p,
      'eb_pension_fund_value',
      'eb_provident_fund_value',
      'eb_retirement_contribution_employee',
      'eb_retirement_contribution_employer',
    ) > 0;
  const groupRisk = employee.filter(hasGroupRisk);
  // Every policy through an employer is listed somewhere: one with no figures
  // recorded yet goes with the employer's retirement fund, as Policies lists it.
  const groupRetirement = employee.filter((p) => hasGroupRetirement(p) || !hasGroupRisk(p));
  const others = input.holdings.filter((h) => OTHER_BUCKETS.has(h.category));

  const sections: Section[] = [];
  const cards: Card[] = [];
  const area = (id: PlanAreaId) => plan.areas.find((a) => a.id === id);
  const verdict = (id: PlanAreaId): Cell => {
    const a = area(id);
    if (!a || a.status === 'not-reviewed') {
      return { text: 'Not reviewed', sub: a?.note ? `${a.note}.` : undefined, tone: 'muted' };
    }
    const tone: Tone =
      a.status === 'on-track' ? 'covered' : a.status === 'shortfall' ? 'short' : 'warn';
    const detail = a.against ? `${a.headline} ${a.against}.` : `${a.note ?? a.headline}.`;
    return { text: PLAN_STATUS_LABEL[a.status], sub: detail, tone };
  };

  let premiums = 0;
  let invested = 0;
  let retired = 0;
  let cover = { life: 0, disability: 0, severe: 0, incomeTemporary: 0, incomePermanent: 0 };

  const medical = pols('medical');
  if (riskAll.length + groupRisk.length + medical.length > 0) {
    const tables: Table[] = [];
    const notes = [RECORDED];
    if (riskAll.length + groupRisk.length > 0) {
      const risk = riskTable(
        riskAll.filter((p) => !isBusiness(p)),
        riskAll.filter(isBusiness),
        groupRisk,
        byId,
        published('risk') ? extractRiskFinalNeeds(overview.fnaResultsMap.risk) : null,
      );
      tables.push(risk.table);
      premiums += risk.totals.premium;
      cover = {
        life: risk.totals.life,
        disability: risk.totals.disability,
        severe: risk.totals.severe,
        incomeTemporary: risk.totals.incomeTemporary,
        incomePermanent: risk.totals.incomePermanent,
      };
      cards.push({
        title: 'Risk cover',
        section: sections.length,
        facts: [
          ['Policies', String(riskAll.length + groupRisk.length)],
          ['Life cover', money(risk.totals.life)],
          ['Disability', money(risk.totals.disability)],
          ['Premiums', `${money(risk.totals.premium)} a month`],
        ],
        verdict: verdict('risk'),
      });
      if (groupRisk.length > 0 || riskAll.some(isBusiness)) {
        notes.push(
          'Cover through your employer ends when you leave that employer, and business cover pays your business. Both are shown but not counted in what you hold.',
        );
      }
      if (published('risk')) {
        notes.push(
          'What your plan needs comes from your published needs analysis. What is short counts policies added since then. A change to an older policy, or one that has ended, counts once your adviser reviews the analysis.',
        );
      }
    }
    if (medical.length > 0) {
      const med = medicalTable(medical, byId);
      tables.push(med.table);
      premiums += med.totals.premium;
      cards.push({
        title: 'Medical aid',
        section: sections.length,
        facts: [
          ['Scheme', medical[0].providerName || '–'],
          ['Plan', byId.get(medical[0].id)?.product || '–'],
          ['Premium', `${money(med.totals.premium)} a month`],
        ],
        verdict: verdict('medical'),
      });
    }
    sections.push({
      title: tables.length === 2 ? 'Risk cover and medical aid' : tables[0].title,
      tables,
      notes,
    });
  }

  const retirement = pols('retirement');
  if (retirement.length + groupRetirement.length > 0) {
    const ret = retirementTable(retirement, groupRetirement, byId, plan);
    premiums += ret.totals.premium;
    invested += ret.totals.value;
    retired = ret.totals.value;
    cards.push({
      title: 'Retirement',
      section: sections.length,
      facts: [
        ['Policies', String(retirement.length + groupRetirement.length)],
        ['Value today', money(ret.totals.value)],
        ['You pay', `${money(ret.totals.premium)} a month`],
      ],
      verdict: verdict('retirement'),
    });
    sections.push({
      title: 'Retirement',
      tables: [ret.table],
      notes: [
        RECORDED,
        'Projected values are the provider’s illustrations. They are not guarantees.',
        'Retirement fund benefits are paid by the fund trustees, who are guided by your nomination and are not bound by it.',
      ],
    });
  }

  const investments = pols('investment');
  if (investments.length + others.length > 0) {
    const tables: Table[] = [];
    if (investments.length > 0) {
      const inv = investmentTable(investments, byId);
      tables.push(inv.table);
      premiums += inv.totals.premium;
      invested += inv.totals.value;
      cards.push({
        title: 'Investments',
        section: sections.length,
        facts: [
          ['Policies', String(investments.length)],
          ['Value today', money(inv.totals.value)],
          ['You pay', `${money(inv.totals.premium)} a month`],
        ],
        verdict: verdict('investment'),
      });
    }
    if (others.length > 0) {
      const other = otherTable(others);
      tables.push(other.table);
      premiums += other.totals.premium;
    }
    sections.push({
      title: investments.length > 0 ? 'Investments' : 'Other policies',
      tables,
      notes: [
        RECORDED,
        'Values are as each provider reported them. Past returns do not predict future returns.',
      ],
    });
  }

  const income = incomeBenefit(cover.incomeTemporary, cover.incomePermanent)?.first ?? 0;
  const reviewed = plan.lastReviewedAt ? day(plan.lastReviewedAt) : '';
  return {
    clientName: input.clientName,
    asAt: format(now, 'd MMM yyyy, HH:mm'),
    band: [
      ['Life cover', money(cover.life)],
      ['Disability', money(cover.disability)],
      ['Severe illness', money(cover.severe)],
      ['Income protection', income > 0 ? `${money(income)} pm` : money(0)],
      ['Invested', money(invested)],
      ['You pay a month', money(premiums)],
    ],
    cards,
    totals: { ...cover, premiums, retirement: retired, invested },
    notes: [
      'Figures are as Navigate Wealth last recorded them from each provider. Each table shows the date it was updated.',
      'Cover through your employer and business cover are shown on their page and not counted in these totals.',
      reviewed
        ? `Verdicts come from the needs analyses your adviser published, most recently on ${reviewed}.`
        : 'Your adviser has not published a needs analysis yet, so no area carries a verdict.',
    ],
    sections,
    fileName: `Portfolio schedule ${format(now, 'yyyy-MM-dd')}`,
  };
}
