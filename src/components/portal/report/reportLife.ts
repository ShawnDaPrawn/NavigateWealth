/**
 * The client report's pages on the client's own records: what they own and
 * owe, their money each month, and their family and estate.
 *
 * They read the client's profile as it was last saved and the estate analysis
 * the adviser published. Like `reportSections.ts`, nothing here works out a
 * figure the adviser has not: estate duty and the cash an estate needs appear
 * only as the published analysis gives them.
 */
import { budgetSplit, ownBudgetLines } from '@/shared/budget/budgetSplit';
import {
  deriveLiabilityBudgetExpenses,
  type KnownBudgetExpense,
} from '@/shared/budget/knownBudgetExpenses';
import { differenceInYears } from 'date-fns';
import {
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  answerLabel,
  answerOption,
} from '@/shared/client-profile';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import { formatDay } from '../home/homePlan';
import { publishedOn } from './reportSections';
import type { Block, Cell, ReportInput, ReportPage, ReportProfile, Stat } from './reportTypes';

export const LIFE_SECTION = {
  balance: 'What you own and owe',
  money: 'Your money each month',
  family: 'Your family and estate',
} as const;

/** The title of the estate table, which the at-a-glance page links to. */
export const ESTATE_TABLE = 'Your estate';

const money = (n: number) => formatCurrencyWhole(n);
const DASH: Cell = { text: '–', tone: 'muted' };

function amount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** A figure the record holds, or undefined when it holds none. */
function figure(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** "Home Loan", "home-loan" and "HOME LOAN" all read "Home loan". */
function sentence(value: string | undefined): string {
  const text = (value ?? '').replace(/[-_]+/g, ' ').trim().toLowerCase();
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

/** What kind of asset or debt a row is, with an "Other" row's own description. */
function kind(type?: string, customType?: string): string {
  if (customType?.trim() && (!type || type.toLowerCase() === 'other')) return customType.trim();
  return sentence(type) || 'Other';
}

// ── What you own and owe ────────────────────────────────────────────────────

export function balancePage(profile: ReportProfile | null | undefined): ReportPage | null {
  const assets = (profile?.assets ?? []).filter((a) => amount(a.value) !== 0);
  const debts = (profile?.liabilities ?? []).filter(
    (l) => amount(l.outstandingBalance) !== 0 || amount(l.monthlyPayment) !== 0,
  );
  if (assets.length === 0 && debts.length === 0) return null;

  const owned = assets.reduce((s, a) => s + amount(a.value), 0);
  const owed = debts.reduce((s, l) => s + amount(l.outstandingBalance), 0);
  const repayments = debts.reduce((s, l) => s + amount(l.monthlyPayment), 0);

  const blocks: Block[] = [
    {
      kind: 'stats',
      stats: [
        { label: 'You own', value: money(owned) },
        { label: 'You owe', value: money(owed) },
        {
          label: 'Net worth',
          value: money(owned - owed),
          tone: owned - owed < 0 ? 'short' : undefined,
        },
        { label: 'Debt repayments', value: `${money(repayments)} pm` },
      ],
    },
  ];

  if (assets.length > 0) {
    blocks.push({
      kind: 'table',
      table: {
        title: 'What you own',
        caption: '',
        columns: [
          { label: 'Asset', width: 0.42 },
          { label: 'Kind', width: 0.3 },
          { label: 'Value', width: 0.28, align: 'right' },
        ],
        rows: [...assets]
          .sort((a, b) => amount(b.value) - amount(a.value))
          .map((a) => [
            { text: a.name?.trim() || a.description?.trim() || kind(a.type, a.customType) },
            { text: kind(a.type, a.customType) },
            { text: money(amount(a.value)) },
          ]),
        foot: [[{ text: 'Total' }, { text: '' }, { text: money(owned) }]],
      },
    });
  }

  if (debts.length > 0) {
    blocks.push({
      kind: 'table',
      table: {
        title: 'What you owe',
        caption: '',
        columns: [
          { label: 'Debt', width: 0.34 },
          { label: 'Rate', width: 0.14, align: 'right' },
          { label: 'Still owing', width: 0.26, align: 'right' },
          { label: 'You pay a month', width: 0.26, align: 'right' },
        ],
        rows: [...debts]
          .sort((a, b) => amount(b.outstandingBalance) - amount(a.outstandingBalance))
          .map((l) => {
            const rate = figure(l.interestRate);
            const name = l.name?.trim() || kind(l.type, l.customType);
            const lender = l.provider?.trim();
            return [
              { text: lender && !name.includes(lender) ? `${name}\n${lender}` : name },
              rate && rate > 0 ? { text: `${rate}%` } : DASH,
              { text: money(amount(l.outstandingBalance)) },
              amount(l.monthlyPayment) > 0 ? { text: money(amount(l.monthlyPayment)) } : DASH,
            ];
          }),
        foot: [
          [{ text: 'Total' }, { text: '' }, { text: money(owed) }, { text: money(repayments) }],
        ],
      },
    });
  }

  blocks.push({
    kind: 'notes',
    notes: [
      'As you or your adviser last entered them in your profile. Your policies are on the pages that follow, not in these tables.',
      'To correct a value, update your profile or tell your adviser.',
    ],
  });
  return {
    title: LIFE_SECTION.balance,
    lead: 'The assets and debts your profile records, and what they leave you worth.',
    blocks,
  };
}

// ── Your money each month ───────────────────────────────────────────────────

export function moneyPage(
  profile: ReportProfile | null | undefined,
  premiums: number,
  policyExpenses: ReadonlyArray<KnownBudgetExpense> = [],
): ReportPage | null {
  const gross = amount(profile?.grossMonthlyIncome) || amount(profile?.grossIncome);
  const net = amount(profile?.netMonthlyIncome) || amount(profile?.netIncome);
  const repayments = (profile?.liabilities ?? []).reduce((s, l) => s + amount(l.monthlyPayment), 0);
  const own = ownBudgetLines(profile?.budgetExpenses).filter((e) => amount(e.amount) > 0);
  if (!gross && !net && own.length === 0) return null;

  const stats: Stat[] = [];
  if (gross) stats.push({ label: 'Income before tax', value: `${money(gross)} pm` });
  if (net) stats.push({ label: 'Take-home pay', value: `${money(net)} pm` });
  stats.push({ label: 'Policies and contributions', value: `${money(premiums)} pm` });
  stats.push({ label: 'Debt repayments', value: `${money(repayments)} pm` });
  const blocks: Block[] = [{ kind: 'stats', stats }];

  if (own.length > 0) {
    // The client's own lines with the premiums and repayments the platform
    // knows, as Home and Profile add up the same budget.
    const { groups, total, left } = budgetSplit(net, own, [
      ...deriveLiabilityBudgetExpenses(profile?.liabilities),
      ...policyExpenses,
    ]);
    const share = (n: number) => (net > 0 ? `${Math.round((n / net) * 100)}%` : '–');
    blocks.push({
      kind: 'table',
      table: {
        title: 'Your budget',
        caption:
          net > 0 ? 'Shares are of your take-home pay' : 'Add your take-home pay to see shares',
        columns: [
          { label: 'Spending', width: 0.34 },
          { label: 'A month', width: 0.24, align: 'right' },
          { label: 'Share', width: 0.18, align: 'right' },
          { label: 'Guide', width: 0.24, align: 'right' },
        ],
        rows: groups.map((group) => [
          { text: group.label },
          { text: money(group.total) },
          { text: share(group.total) },
          { text: `${group.guide}%` },
        ]),
        foot: [[{ text: 'Total' }, { text: money(total) }, { text: share(total) }, { text: '' }]],
      },
    });
    if (net > 0) {
      blocks.push({
        kind: 'notes',
        notes: [
          left >= 0
            ? `Your budget leaves ${money(left)} a month of your take-home pay unallocated.`
            : `Your budget is ${money(-left)} a month more than your take-home pay.`,
          'It counts the lines you entered and the premiums and debt repayments on your record.',
          'The guide is the 50/30/20 split your budget in the portal uses: a rule of thumb, not advice.',
        ],
      });
    }
  } else {
    blocks.push({
      kind: 'text',
      paragraphs: [
        'You have not set up a budget in your profile. Once you add your monthly spending there, this page shows how it splits between needs, wants and savings.',
      ],
    });
  }

  return {
    title: LIFE_SECTION.money,
    lead: 'Your income, what goes to your policies and debts, and how your budget splits, as your profile records them.',
    blocks,
  };
}

// ── Your family and estate ──────────────────────────────────────────────────

const REGIME: Record<string, string> = {
  in_community: 'in community of property',
  out_community_no_accrual: 'by antenuptial contract',
  out_community_accrual: 'by antenuptial contract, with accrual',
  'customary-marriage': 'by customary marriage',
};

interface EstateRecord {
  results?: {
    /** Older records only; the estate wizard stores the summary below. */
    estateValue?: unknown;
    estateDuty?: unknown;
    liquidityNeeds?: unknown;
    executiveSummary?: { grossEstateValue?: unknown };
    deathBalanceSheet?: {
      grossEstateAssets?: { total?: unknown };
      estateDuty?: { estimatedEstateDuty?: unknown };
    };
    liquidityAnalysis?: { liquidityRequired?: { total?: unknown }; liquidityAvailable?: unknown };
  };
  inputs?: {
    willInfo?: {
      hasValidWill?: string;
      dateOfLastWill?: string;
      willNeedsUpdate?: boolean;
      willUpdateReason?: string;
      executorNominated?: string;
      guardianNominated?: string;
    };
  };
}

/** The figures the published estate analysis stored, each only if it stored it. */
function estateStats(record: EstateRecord): Stat[] {
  const r = record.results ?? {};
  // The gross estate as `EstatePlanningResults` stores it: the summary, then
  // the balance sheet's total, then the field older records used.
  const value = figure(
    r.executiveSummary?.grossEstateValue ??
      r.deathBalanceSheet?.grossEstateAssets?.total ??
      r.estateValue,
  );
  const duty = figure(r.deathBalanceSheet?.estateDuty?.estimatedEstateDuty ?? r.estateDuty);
  const needed = figure(r.liquidityAnalysis?.liquidityRequired?.total ?? r.liquidityNeeds);
  const available = figure(r.liquidityAnalysis?.liquidityAvailable);
  const stats: Stat[] = [];
  if (value !== undefined) stats.push({ label: 'Your estate', value: money(value) });
  if (duty !== undefined) stats.push({ label: 'Estate duty', value: money(duty) });
  if (needed !== undefined) stats.push({ label: 'Cash it would need', value: money(needed) });
  if (available !== undefined) {
    const short = needed !== undefined ? needed - available : 0;
    stats.push({
      label: 'Cash it would have',
      value: money(available),
      ...(needed === undefined
        ? {}
        : short > 0
          ? { sub: `${money(short)} short`, tone: 'short' as const }
          : { sub: 'enough', tone: 'covered' as const }),
    });
  }
  return stats;
}

function willPoints(record: EstateRecord, hasChildren: boolean) {
  const will = record.inputs?.willInfo;
  const points: Array<{ lead: string; text: string }> = [];
  if (!will) return points;
  if (will.hasValidWill === 'yes') {
    const signed = will.dateOfLastWill ? formatDay(will.dateOfLastWill) : '';
    points.push({ lead: 'You have a valid will.', text: signed ? `It is dated ${signed}.` : '' });
  } else if (will.hasValidWill === 'no') {
    points.push({
      lead: 'You do not have a valid will.',
      text: 'Without one, your estate is shared under the Intestate Succession Act, not as you choose.',
    });
  }
  if (will.willNeedsUpdate) {
    points.push({ lead: 'Your will needs updating.', text: will.willUpdateReason?.trim() ?? '' });
  }
  if (will.executorNominated === 'person' || will.executorNominated === 'professional') {
    points.push({ lead: 'You have named an executor.', text: '' });
  } else if (will.executorNominated === 'none') {
    points.push({
      lead: 'You have not named an executor.',
      text: 'Your adviser can help you name one.',
    });
  }
  if (hasChildren && will.guardianNominated === 'yes') {
    points.push({ lead: 'You have named a guardian for your children.', text: '' });
  } else if (hasChildren && will.guardianNominated === 'no') {
    points.push({ lead: 'You have not named a guardian for your children.', text: '' });
  }
  return points;
}

export function familyPage(input: ReportInput): ReportPage | null {
  const profile = input.overview.profile;
  const family = (profile?.familyMembers ?? []).filter((m) => m.fullName?.trim());
  const estateOn = publishedOn(input.overview, 'estate');
  if (family.length === 0 && !estateOn) return null;

  const blocks: Block[] = [];
  const status = answerLabel(MARITAL_STATUS_OPTIONS, profile?.maritalStatus).toLowerCase();
  const regime = REGIME[answerOption(MARITAL_REGIME_OPTIONS, profile?.maritalRegime)?.value ?? ''];
  if (status) {
    blocks.push({
      kind: 'text',
      paragraphs: [
        regime && status === 'married'
          ? `Your profile records you as married ${regime}.`
          : `Your profile records you as ${status}.`,
      ],
    });
  }

  if (family.length > 0) {
    blocks.push({
      kind: 'table',
      table: {
        title: 'Your family',
        caption: '',
        columns: [
          { label: 'Name', width: 0.4 },
          { label: 'Relationship', width: 0.24 },
          { label: 'Age', width: 0.12, align: 'right' },
          { label: 'Depends on you', width: 0.24, align: 'right' },
        ],
        rows: family.map((m) => {
          const born = m.dateOfBirth ? new Date(m.dateOfBirth) : null;
          const age =
            born && !Number.isNaN(born.getTime()) ? differenceInYears(input.now, born) : null;
          return [
            { text: m.fullName!.trim() },
            m.relationship ? { text: sentence(m.relationship) } : DASH,
            age !== null && age >= 0 ? { text: String(age) } : DASH,
            { text: m.isFinanciallyDependent ? 'Yes' : 'No' },
          ];
        }),
        foot: [],
      },
    });
  }

  if (estateOn) {
    const record = (input.overview.fnaResultsMap.estate ?? {}) as EstateRecord;
    const stats = estateStats(record);
    const hasChildren = family.some((m) => sentence(m.relationship) === 'Child');
    const points = willPoints(record, hasChildren);
    if (stats.length > 0) {
      blocks.push({
        kind: 'table',
        table: {
          title: ESTATE_TABLE,
          caption: `Estate needs analysis, published ${estateOn}`,
          columns: [
            { label: 'If you died today', width: 0.64 },
            { label: 'Amount', width: 0.36, align: 'right' },
          ],
          rows: stats.map((s) => [
            { text: s.sub ? `${s.label} (${s.sub})` : s.label },
            { text: s.value, tone: s.tone },
          ]),
          foot: [],
        },
      });
    }
    if (points.length > 0) blocks.push({ kind: 'points', heading: 'Your will', points });
    blocks.push({
      kind: 'notes',
      notes: [
        'Estate duty and the cash your estate would need are as your estate needs analysis worked them out. Your adviser will talk you through them.',
      ],
    });
  } else {
    blocks.push({
      kind: 'text',
      heading: 'Your estate',
      paragraphs: [
        'Your adviser has not published an estate needs analysis for you yet. You can start your will in the will builder in the portal, and your adviser will review it with you.',
      ],
    });
  }

  return {
    title: LIFE_SECTION.family,
    lead: 'The people who depend on you, and what would happen to your estate.',
    blocks,
  };
}
