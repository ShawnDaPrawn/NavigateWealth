/**
 * The client report's section pages. Each reads what the practice holds, the
 * analyses the adviser published and the portfolio schedule's own totals, so
 * the report, the schedule, Home and Policies give the same figures.
 *
 * Nothing here works out a new figure the adviser has not: a need, a gap or
 * an extra contribution is shown only from a published analysis, a gap with
 * the cover recorded since then counted (`clientOverview/coverSince.ts`).
 */
import type { LifeCoverCalculation } from '@/shared/fna-calculations/riskPlanning';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { extractRiskFinalNeeds, incomeBenefit } from '../../admin/modules/client-management';
import type { Schedule } from '../../pages/productsServices/schedule/scheduleModel';
import type { ProductHolding } from '../../pages/portfolio/api';
import { formatDay, type HomePlan } from '../home/homePlan';
import { portraitTable } from './reportTables';
import type { Block, Cell, OverviewForReport, ReportPage, Table } from './reportTypes';

export const SECTION = {
  protection: 'Protecting your family',
  retirement: 'Your retirement',
  holdings: 'Everything you hold',
  sources: 'Where the figures come from',
} as const;

const money = (n: number) => formatCurrencyWhole(n);
const DASH: Cell = { text: '–', tone: 'muted' };

/** The date of the analysis published under `key`, if it is published. */
export function publishedOn(overview: OverviewForReport, key: string): string | undefined {
  const f = overview.fnaStatuses.find((s) => s.key === key && s.status === 'published');
  if (!f) return undefined;
  return formatDay(f.publishedAt) || 'a date not recorded';
}

/** The schedule's table titled `title`, narrowed for a portrait page. */
function findTable(schedule: Schedule, title: string): Table | undefined {
  const table = schedule.sections.flatMap((s) => s.tables).find((t) => t.title === title);
  return table && portraitTable(table);
}

// ── Protecting your family ──────────────────────────────────────────────────

function lifeBreakdown(raw: Record<string, unknown> | null | undefined, finalNeed: number) {
  const life = (raw?.calculations as { life?: LifeCoverCalculation } | undefined)?.life;
  if (!life || !(life.grossNeed > 0)) return null;
  const years = life.incomeReplacementCapital.provisionTerm;
  const rows: Array<[string, number]> = [
    ['To pay off what you owe', life.immediateCapital.outstandingDebt],
    ['For funeral and final expenses', life.immediateCapital.funeralFinalExpenses],
    ['For estate costs', life.immediateCapital.estateCosts],
    [
      years ? `To replace your income for ${years} years` : 'To replace your income',
      life.incomeReplacementCapital.total,
    ],
    ['For your children’s education', life.educationCapital.total],
  ];
  const body: Cell[][] = rows
    .filter(([, n]) => n > 0)
    .map(([label, n]) => [{ text: label }, { text: money(n) }]);
  if ((life.liquidAssetsOffset ?? 0) > 0) {
    body.push([
      { text: 'Less what you already have in cash and investments' },
      { text: `−${money(life.liquidAssetsOffset!)}` },
    ]);
  }
  const table: Table = {
    title: 'How your life cover need was worked out',
    caption: 'If you died today, your family would need',
    columns: [
      { label: 'What for', width: 0.7 },
      { label: 'Amount', width: 0.3, align: 'right' },
    ],
    rows: body,
    foot: [[{ text: 'Total need' }, { text: money(life.grossNeed) }]],
  };
  const adjusted = finalNeed > 0 && Math.abs(finalNeed - life.grossNeed) >= 1;
  return { table, adjusted };
}

export function protectionPage(
  overview: OverviewForReport,
  schedule: Schedule,
  plan: HomePlan,
): ReportPage | null {
  const t = schedule.totals;
  const riskOn = publishedOn(overview, 'risk');
  const riskTable = findTable(schedule, 'Risk cover');
  const medicalTable = findTable(schedule, 'Medical aid');
  if (!riskTable && !medicalTable && !riskOn) return null;

  const blocks: Block[] = [];
  const needs = riskOn ? extractRiskFinalNeeds(overview.fnaResultsMap.risk) : [];
  const need = (type: string) => needs.find((n) => n.riskType === type);
  const lines: Array<[string, number, ReturnType<typeof need>, boolean]> = [
    ['Life cover', t.life, need('life'), false],
    ['Severe illness', t.severe, need('severeIllness'), false],
    ['Capital disability', t.disability, need('disability'), false],
  ];
  // Two monthly benefits, one after the other: a line each, never one sum.
  const incomeLines: typeof lines = [
    ['Income protection, temporary', t.incomeTemporary, need('incomeProtectionTemporary'), true],
    ['Income protection, permanent', t.incomePermanent, need('incomeProtectionPermanent'), true],
  ];
  const fmt = (n: number, monthly: boolean) => (monthly ? `${money(n)} pm` : money(n));

  if (riskOn) {
    blocks.push({
      kind: 'table',
      table: {
        title: 'What you hold against what your plan needs',
        caption: `Risk needs analysis, published ${riskOn}`,
        columns: [
          { label: 'Cover', width: 0.31 },
          { label: 'You hold', width: 0.23, align: 'right' },
          { label: 'Plan needs', width: 0.23, align: 'right' },
          { label: 'Difference', width: 0.23, align: 'right' },
        ],
        rows: [...lines, ...incomeLines].map(([label, held, n, monthly]) => [
          { text: label },
          held > 0 ? { text: fmt(held, monthly) } : DASH,
          n && n.grossNeed > 0 ? { text: fmt(n.grossNeed, monthly) } : DASH,
          !n || n.grossNeed <= 0
            ? DASH
            : n.netShortfall > 0
              ? { text: `${fmt(n.netShortfall, monthly)} short`, tone: 'short' }
              : { text: 'Covered', tone: 'covered' },
        ]),
        foot: [],
      },
    });
    // "You hold" is today's cover, and the difference may not be, so say so.
    blocks.push({
      kind: 'notes',
      notes: [
        'What your plan needs comes from your published needs analysis. The difference counts policies added since then. A change to an older policy, or one that has ended, counts once your adviser reviews the analysis.',
      ],
    });
    const life = need('life');
    const breakdown = lifeBreakdown(overview.fnaResultsMap.risk, life?.grossNeed ?? 0);
    if (breakdown) {
      blocks.push({ kind: 'table', table: breakdown.table });
      if (breakdown.adjusted && life) {
        blocks.push({
          kind: 'notes',
          notes: [
            `Your adviser set the need at ${money(life.grossNeed)} after reviewing this calculation with you. The table above uses that figure.`,
          ],
        });
      }
    }
  } else {
    const income = incomeBenefit(t.incomeTemporary, t.incomePermanent);
    blocks.push({
      kind: 'stats',
      stats: [
        ...lines.map(([label, held]) => ({ label, value: money(held) })),
        {
          label: 'Income protection',
          value: income ? fmt(income.first, true) : money(0),
          ...(income?.then ? { sub: `Then ${fmt(income.then, true)}` } : {}),
        },
      ],
    });
    blocks.push({
      kind: 'text',
      paragraphs: [
        'Your adviser has not published a risk needs analysis for you yet, so this shows the cover you hold, not what your family would need. Ask your adviser for one.',
      ],
    });
  }

  if (riskTable) blocks.push({ kind: 'table', table: riskTable });
  if (medicalTable) {
    const medical = plan.areas.find((a) => a.id === 'medical');
    blocks.push({ kind: 'table', table: medicalTable });
    if (medical && medical.status !== 'not-reviewed' && medical.against) {
      blocks.push({ kind: 'notes', notes: [`Medical aid: ${medical.against}.`] });
    }
  }
  blocks.push({
    kind: 'notes',
    notes: [
      'Cover through your employer and business cover are listed but not counted in what you hold.',
      'The policy contract decides what is paid.',
    ],
  });
  return {
    title: SECTION.protection,
    lead: 'What would be paid if you died, became seriously ill or could not work, set against what your family would need.',
    blocks,
  };
}

// ── Your retirement ─────────────────────────────────────────────────────────

/**
 * How much of the retirement need the client is on course for, in percent, or
 * null when no published analysis measured it. A projection of nothing is
 * still measured (0%); a need of nothing is met (100%).
 */
export function retirementShare(r: HomePlan['retirement']): number | null {
  if (!r.reviewed || !Number.isFinite(r.projected) || !Number.isFinite(r.required)) return null;
  const projected = r.projected ?? 0;
  const required = r.required ?? 0;
  if (projected >= required) return 100;
  // 99.6% is still short: never say 100% while the analysis shows a gap.
  return Math.min(Math.round((projected / required) * 100), 99);
}

export function retirementPage(
  overview: OverviewForReport,
  schedule: Schedule,
  plan: HomePlan,
): ReportPage | null {
  const r = plan.retirement;
  const table = findTable(schedule, 'Retirement policies');
  if (!table && !r.reviewed) return null;
  const on = publishedOn(overview, 'retirement');
  const blocks: Block[] = [];
  const saved = Math.max(r.saved, schedule.totals.retirement);

  const share = retirementShare(r);
  if (share !== null) {
    const projected = r.projected ?? 0;
    const required = r.required ?? 0;
    const gap = Math.max(required - projected, 0);
    blocks.push({
      kind: 'stats',
      stats: [
        { label: 'Saved today', value: money(saved) },
        { label: 'On course for', value: money(projected), sub: 'At retirement' },
        { label: 'Your plan needs', value: money(required), sub: 'At retirement' },
        gap > 0
          ? {
              label: 'Gap',
              value: money(gap),
              sub: r.extraMonthly ? `${money(r.extraMonthly)} pm closes it` : undefined,
              tone: 'short',
            }
          : { label: 'Gap', value: 'None', sub: 'On course', tone: 'covered' },
      ],
    });
    blocks.push({
      kind: 'bars',
      heading: `On course for ${share}% of what your plan needs`,
      caption: `Retirement needs analysis, published ${on}`,
      bars: [
        {
          label: 'As you are',
          value: projected,
          text: money(projected),
          tone: gap > 0 ? 'short' : 'covered',
        },
        { label: 'What your plan needs', value: required, text: money(required) },
      ],
    });
    blocks.push({
      kind: 'text',
      heading: 'Closing the gap',
      paragraphs: [
        gap > 0 && r.extraMonthly
          ? `Your retirement needs analysis says ${money(r.extraMonthly)} more a month, from now until you retire, would close the gap. Your adviser will talk you through how, and what it costs after tax.`
          : gap > 0
            ? 'Your retirement needs analysis shows a gap. Your adviser will talk you through how to close it.'
            : 'Your retirement needs analysis says you are on course. Keep your contributions going, and review them when your income changes.',
      ],
    });
  } else {
    blocks.push({
      kind: 'stats',
      stats: [
        { label: 'Saved today', value: money(saved) },
        { label: 'Going in a month', value: money(r.monthlyIn) },
      ],
    });
    blocks.push({
      kind: 'text',
      paragraphs: [
        'Your adviser has not published a retirement needs analysis for you yet, so this shows what you have saved, not whether it is enough. Ask your adviser for one.',
      ],
    });
  }
  if (table) blocks.push({ kind: 'table', table });
  blocks.push({
    kind: 'notes',
    notes: [
      'Projections are estimates. They are not guarantees, and depend on returns, costs and inflation.',
      'Retirement fund benefits are paid by the fund trustees, who are guided by your nomination and are not bound by it.',
    ],
  });
  return {
    title: SECTION.retirement,
    lead: 'How far your retirement savings are on course to take you, against what your plan needs.',
    blocks,
  };
}

// ── Everything you hold ─────────────────────────────────────────────────────

export function holdingsPage(schedule: Schedule): ReportPage | null {
  const tables = schedule.sections.flatMap((s) => s.tables);
  if (tables.length === 0) return null;
  return {
    title: SECTION.holdings,
    lead: 'Every policy Navigate Wealth looks after for you, with the date we last updated each one.',
    blocks: [
      ...tables.map((table): Block => ({ kind: 'table', table: portraitTable(table) })),
      {
        kind: 'notes',
        notes: [
          'Figures are as Navigate Wealth last recorded them from each provider, on the date in the Updated column.',
          'Your portfolio schedule, on Policies, sets out the same policies on landscape pages.',
        ],
      },
    ],
  };
}

// ── Where the figures come from ─────────────────────────────────────────────

const ANALYSES: Array<[string, string]> = [
  ['risk', 'Risk needs analysis'],
  ['medical', 'Medical aid needs analysis'],
  ['retirement', 'Retirement needs analysis'],
  ['investment', 'Investment needs analysis'],
  ['estate', 'Estate needs analysis'],
];

function updatedRange(holdings: ProductHolding[]): string {
  const times = holdings
    .map((h) => (h.updatedAt ? new Date(h.updatedAt).getTime() : NaN))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  if (times.length === 0) return 'Not recorded';
  const first = formatDay(new Date(times[0]).toISOString());
  const last = formatDay(new Date(times[times.length - 1]).toISOString());
  return first === last ? first : `${first} to ${last}`;
}

export function sourcesPage(
  overview: OverviewForReport,
  holdings: ProductHolding[],
  asAt: string,
  /** More sources, such as the fund library, when the report used them. */
  extra: Cell[][] = [],
): ReportPage {
  const rows: Cell[][] = [
    [
      { text: 'Policy details and values' },
      { text: 'Each provider’s figures, as Navigate Wealth recorded them' },
      { text: updatedRange(holdings) },
    ],
  ];
  for (const [key, label] of ANALYSES) {
    const on = publishedOn(overview, key);
    rows.push([
      { text: `What your plan needs: ${label.replace(' needs analysis', '').toLowerCase()}` },
      { text: `Your ${label.toLowerCase()}` },
      on ? { text: `Published ${on}` } : { text: 'Not published yet', tone: 'muted' },
    ]);
  }
  rows.push(...extra);
  rows.push([
    { text: 'Net worth, budget and family' },
    { text: 'Your profile' },
    { text: 'As you or your adviser last entered them' },
  ]);
  return {
    title: SECTION.sources,
    lead: `This report was put together at ${asAt}, the moment you downloaded it. Download it again at any time for the latest figures.`,
    blocks: [
      {
        kind: 'table',
        table: {
          title: 'What this report uses',
          caption: '',
          columns: [
            { label: 'Figures', width: 0.34 },
            { label: 'Source', width: 0.4 },
            { label: 'Date', width: 0.26 },
          ],
          rows,
          foot: [],
        },
      },
      {
        kind: 'text',
        heading: 'Please note',
        paragraphs: [
          'This report sets out what Navigate Wealth holds for you and what the needs analyses your adviser published say. It is not new advice, and nothing in it is a recommendation to buy, change or cancel a product. Speak to your adviser before you act on it.',
          'The policy contract decides what is paid. Projections are estimates, not guarantees. Past returns do not predict future returns.',
          'If a figure here is wrong or out of date, tell your adviser, or send an instruction from Policies in the portal.',
        ],
      },
    ],
  };
}
