/**
 * The client report: where the client's plan stands, as Navigate Wealth holds
 * it at the moment they download it.
 *
 * Pure. It builds the portfolio schedule first and reads its tables and
 * totals, and it takes every verdict from the plan Home and Policies show, so
 * the report cannot disagree with them. A need, a gap or a verdict appears
 * only against an analysis the adviser published. `reportPdf.ts` draws it.
 */
import { profileBudget } from '@/shared/budget/budgetSplit';
import { derivePolicyBudgetExpenses } from '@/shared/budget/knownBudgetExpenses';
import { format } from 'date-fns';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { assessRiskCover, extractRiskFinalNeeds } from '../../admin/modules/client-management';
import { buildSchedule } from '../../pages/productsServices/schedule/scheduleModel';
import { PLAN_STATUS_LABEL, type PlanArea, type PlanAreaId } from '../home/homePlan';
import {
  SECTION,
  holdingsPage,
  protectionPage,
  publishedOn,
  retirementPage,
  retirementShare,
  sourcesPage,
} from './reportSections';
import { ESTATE_TABLE, LIFE_SECTION, balancePage, familyPage, moneyPage } from './reportLife';
import { factSheetRange, fundsPage, heldFundIds } from './reportFunds';
import type { AreaRow, Glance, Report, ReportInput, ReportPage, Stat, Tone } from './reportTypes';

export type * from './reportTypes';

const money = (n: number) => formatCurrencyWhole(n);

/** The section page each plan area is covered on, and the table that shows it there. */
const AREA_SECTION: Partial<Record<PlanAreaId, [string, string]>> = {
  risk: [SECTION.protection, 'Risk cover'],
  medical: [SECTION.protection, 'Medical aid'],
  retirement: [SECTION.retirement, 'Retirement policies'],
  investment: [SECTION.holdings, 'Investment policies'],
  estate: [LIFE_SECTION.family, ESTATE_TABLE],
};

/** Whether `page` shows the table titled `table`, or (for a reviewed area) anything at all. */
function covers(page: ReportPage | undefined, table: string, reviewed: boolean): boolean {
  if (!page) return false;
  return reviewed || page.blocks.some((b) => b.kind === 'table' && b.table.title === table);
}

const STATUS_TONE: Record<PlanArea['status'], Tone> = {
  'on-track': 'covered',
  review: 'warn',
  shortfall: 'short',
  'not-reviewed': 'muted',
};

/** How many waiting items the summary names before it counts the rest. */
const WAITING_NAMED = 3;

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** "2 of the 3 plan areas your adviser has reviewed are on track:", worded for one, all and none. */
function onTrackLead(onTrack: number, reviewed: number): string {
  const one = reviewed === 1;
  if (onTrack === 0) {
    return one
      ? 'The plan area your adviser has reviewed is not on track yet.'
      : `None of the ${reviewed} plan areas your adviser has reviewed is on track yet.`;
  }
  if (onTrack === reviewed) {
    return one
      ? 'The plan area your adviser has reviewed is on track:'
      : `All ${reviewed} plan areas your adviser has reviewed are on track:`;
  }
  return `${onTrack} of the ${reviewed} plan areas your adviser has reviewed ${onTrack === 1 ? 'is' : 'are'} on track:`;
}

function lifeAssessment(overview: ReportInput['overview'], held: number) {
  return publishedOn(overview, 'risk')
    ? assessRiskCover(extractRiskFinalNeeds(overview.fnaResultsMap.risk), held, 'life')
    : undefined;
}

function glance(
  input: ReportInput,
  asAt: string,
  sections: ReportPage[],
  life: ReturnType<typeof lifeAssessment>,
): Glance {
  const { overview, plan } = input;
  const points: Glance['points'] = [];

  const net = overview.netWorth;
  points.push({
    lead: `Your net worth is ${money(net)}.`,
    text: `You own ${money(overview.totalAssets)} and owe ${money(overview.totalLiabilities)}, as your profile records them.`,
  });

  const reviewed = plan.areas.filter((a) => a.status !== 'not-reviewed');
  const onTrack = reviewed.filter((a) => a.status === 'on-track');
  if (reviewed.length === 0) {
    points.push({
      lead: 'Your adviser has not reviewed your plan yet.',
      text: 'This report shows what you hold. Once your adviser publishes a needs analysis, it will show how that compares with what you need.',
    });
  } else {
    points.push({
      lead: onTrackLead(onTrack.length, reviewed.length),
      text: onTrack.length ? `${list(onTrack.map((a) => a.title.toLowerCase()))}.` : '',
    });
  }

  if (life) {
    if (life.needsReview) {
      points.push({
        lead: 'Review your life cover.',
        text: 'Current cover differs from your published analysis.',
      });
    } else if (life.netShortfall > 0) {
      points.push({
        lead: `Your life cover is ${money(life.netShortfall)} short`,
        text: 'of what your risk needs analysis says your family would need.',
      });
    } else if (life.grossNeed > 0) {
      points.push({
        lead: 'Your life cover meets the need',
        text: 'your risk needs analysis sets.',
      });
    }
  }

  // The summary page is drawn without page breaks, so it names at most
  // WAITING_NAMED items and counts the rest; Home lists them all.
  const waiting = input.waiting ?? [];
  if (waiting.length > 0) {
    const named = waiting
      .slice(0, WAITING_NAMED)
      .map((w) => `${w.title} (${w.kind === 'Sign' ? 'to sign' : 'in progress'})`);
    const rest = waiting.length - named.length;
    points.push({
      lead: `${waiting.length === 1 ? 'One thing is' : `${waiting.length} things are`} waiting for you:`,
      text:
        rest > 0
          ? `${list([...named, `${rest} more, listed on your Home page`])}.`
          : `${list(named)}.`,
    });
  }

  const share = retirementShare(plan.retirement);
  if (share !== null) {
    points.push({
      lead: `Your retirement savings are on course for ${share}%`,
      text: 'of what your plan needs when you retire.',
    });
  }

  const areas: AreaRow[] = plan.areas.map((a) => {
    const [section, table] = AREA_SECTION[a.id] ?? [];
    const page = sections.find((s) => s.title === section);
    return {
      area: a.title,
      status: { text: PLAN_STATUS_LABEL[a.status], tone: STATUS_TONE[a.status] },
      where: a.against ? `${a.headline} ${a.against}.` : `${a.note ?? a.headline}.`,
      section: table && covers(page, table, a.status !== 'not-reviewed') ? section : undefined,
    };
  });

  const last = plan.lastReviewedAt ? publishedDay(plan.lastReviewedAt) : '';
  return {
    points,
    about: [
      `It was put together the moment you downloaded it, from what Navigate Wealth held at ${asAt}. Download it again at any time for the latest figures.`,
      'Nothing in it is new advice. Each verdict comes from a needs analysis your adviser published, and an area without one shows what you hold and no verdict.',
    ],
    caption: last
      ? `Measured against the needs analyses your adviser published, most recently on ${last}`
      : reviewed.length
        ? 'Measured against published needs analyses. The review date is unavailable.'
        : 'No needs analysis has been published yet',
    areas,
  };
}

function publishedDay(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : format(d, 'd MMMM yyyy');
}

function cover(input: ReportInput, life: ReturnType<typeof lifeAssessment>): Stat[] {
  const { overview, plan } = input;
  const stats: Stat[] = [{ label: 'Net worth', value: money(overview.netWorth) }];

  stats.push({
    label: 'Life cover',
    value: money(plan.lifeCover),
    ...(life?.needsReview
      ? { sub: 'Review with your adviser', tone: 'warn' as Tone }
      : life && life.netShortfall > 0
        ? { sub: `${money(life.netShortfall)} short of your need`, tone: 'short' as Tone }
        : life && life.grossNeed > 0
          ? { sub: 'Meets your need', tone: 'covered' as Tone }
          : { sub: 'Not yet measured against a need' }),
  });

  const r = plan.retirement;
  const share = retirementShare(r);
  if (share !== null) {
    const gap = (r.required ?? 0) - (r.projected ?? 0);
    stats.push({
      label: 'Retirement',
      // The cover fits a single line. Keep qualified percentages whole.
      value: typeof share === 'number' ? `${share}% on course` : `${share}%`,
      sub:
        gap <= 0
          ? 'On course'
          : r.extraMonthly
            ? `${money(r.extraMonthly)} a month closes the gap`
            : `${money(gap)} short`,
      tone: gap > 0 ? 'short' : 'covered',
    });
  } else {
    stats.push({ label: 'Retirement savings', value: money(r.saved), sub: 'Not yet reviewed' });
  }
  stats.push({ label: 'You pay a month', value: money(overview.totalAllPremiums) });
  return stats;
}

export function buildReport(input: ReportInput): Report {
  const { overview, plan, now } = input;
  const schedule = buildSchedule({
    clientName: input.clientName,
    now,
    overview,
    holdings: input.holdings,
    plan,
  });
  const asAt = format(now, 'd MMM yyyy, HH:mm');
  const life = lifeAssessment(overview, plan.lifeCover);

  const sections = [
    protectionPage(overview, schedule, plan),
    retirementPage(overview, schedule, plan),
    balancePage({
      ...overview.profile,
      assets: overview.balanceAssets ?? overview.profile?.assets,
    }),
    moneyPage(
      overview.profile,
      overview.budget ??
        profileBudget(
          overview.profile,
          derivePolicyBudgetExpenses(
            Object.values(overview.policiesByCategory).flatMap((rows) => rows ?? []),
          ),
        ),
    ),
    familyPage(input),
    holdingsPage(schedule),
    fundsPage(overview, input.holdings, input.funds ?? null),
  ].filter((p): p is ReportPage => p !== null);
  const fundIds = heldFundIds(overview);
  sections.push(
    sourcesPage(
      overview,
      input.holdings,
      asAt,
      fundIds.length > 0
        ? [
            [
              { text: 'Fund returns and asset mix' },
              { text: 'Each fund’s latest fact sheet, in the fund library' },
              input.funds
                ? { text: factSheetRange(fundIds, input.funds) }
                : { text: 'Could not be reached', tone: 'muted' },
            ],
          ]
        : [],
    ),
  );

  return {
    clientName: input.clientName,
    asAt,
    day: format(now, 'd MMMM yyyy'),
    adviser: input.adviser,
    hasPublishedReview: plan.reviewedCount > 0,
    lastReviewed: plan.lastReviewedAt ? publishedDay(plan.lastReviewedAt) || undefined : undefined,
    cover: cover(input, life),
    glance: glance(input, asAt, sections, life),
    sections,
    fileName: `Financial plan report ${format(now, 'yyyy-MM-dd')}`,
  };
}
