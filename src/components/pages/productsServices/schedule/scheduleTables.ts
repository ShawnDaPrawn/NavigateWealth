/**
 * The schedule's tables, one per kind of product, read off the normalised
 * policies the overview holds. Split out of `scheduleModel.ts`, which decides
 * which tables appear and on which page.
 */
import { format } from 'date-fns';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import {
  type extractRiskFinalNeeds,
  incomeBenefit,
  type OverviewPolicy as Policy,
} from '../../../admin/modules/client-management';
import type { HomePlan } from '@/components/portal/home/homePlan';
import type { ProductHolding } from '../../portfolio/api';
import type { Cell, Table } from './scheduleTypes';

// ── Reading a policy ────────────────────────────────────────────────────────

export const amount = (p: Policy, ...keys: string[]): number => {
  for (const key of keys) {
    const n = Number(p.data?.[key]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
};

export const text = (p: Policy, key: string): string => {
  const v = p.data?.[key];
  return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
};

/** `1 Mar 2019`, or '' for anything that is not a date. */
export function day(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : format(date, 'd MMM yyyy');
}

export const money = (n: number) => formatCurrencyWhole(n);
const DASH: Cell = { text: '–', tone: 'muted' };
const moneyCell = (n: number, sub?: string): Cell => (n > 0 ? { text: money(n), sub } : DASH);
/** A monthly income: what it pays first, and what follows where that is another amount. */
const incomeCell = (temporary: number, permanent: number): Cell => {
  const pays = incomeBenefit(temporary, permanent);
  if (!pays) return DASH;
  return {
    text: money(pays.first),
    sub: `a month${pays.then ? `, then ${money(pays.then)}` : ''}`,
  };
};
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function policyCell(p: Policy, byId: Map<string, ProductHolding>, sub?: string): Cell {
  const holding = byId.get(p.id);
  const product = holding?.product && holding.product !== 'Product' ? holding.product : '';
  const number =
    holding?.policyNumber && holding.policyNumber !== '-' ? `Policy ${holding.policyNumber}` : '';
  return {
    text: [p.providerName || holding?.provider || 'Provider', product].filter(Boolean).join(' '),
    sub: sub ?? (number || undefined),
  };
}

const updated = (p: Policy): Cell => ({ text: day(p.updatedAt) || '–' });

function caption(count: number, noun: [string, string], money: string): string {
  return `${plural(count, noun[0], noun[1])} · ${money}`;
}

// ── Sections ────────────────────────────────────────────────────────────────

export interface Built {
  table: Table;
  /** What the client holds, counted as the overview counts it. */
  totals: Record<string, number>;
}

export function riskTable(
  own: Policy[],
  business: Policy[],
  group: Policy[],
  byId: Map<string, ProductHolding>,
  needs: ReturnType<typeof extractRiskFinalNeeds> | null,
): Built {
  const temporary = (p: Policy) => amount(p, 'risk_temporary_icb');
  const permanent = (p: Policy) => amount(p, 'risk_permanent_icb');
  const sum = (pols: Policy[], read: (p: Policy) => number) =>
    pols.reduce((s, p) => s + read(p), 0);
  const totals = {
    life: sum(own, (p) => amount(p, 'risk_life_cover')),
    disability: sum(own, (p) => amount(p, 'risk_disability')),
    severe: sum(own, (p) => amount(p, 'risk_severe_illness')),
    incomeTemporary: sum(own, temporary),
    incomePermanent: sum(own, permanent),
    // Premiums count business cover: the client pays for it.
    premium: sum([...own, ...business], (p) => amount(p, 'risk_monthly_premium')),
  };

  const row = (p: Policy, counted: boolean, note?: string): Cell[] => {
    const cover = (n: number, sub?: string): Cell =>
      n > 0 ? { text: money(n), sub, tone: counted ? undefined : 'muted' } : DASH;
    return [
      policyCell(p, byId, note),
      { text: day(text(p, 'risk_date_of_inception')) || '–' },
      cover(amount(p, 'risk_life_cover'), counted ? undefined : 'not counted'),
      cover(amount(p, 'risk_disability')),
      cover(amount(p, 'risk_severe_illness')),
      { ...incomeCell(temporary(p), permanent(p)), ...(counted ? {} : { tone: 'muted' }) },
      moneyCell(amount(p, 'risk_monthly_premium')),
      updated(p),
    ];
  };
  const groupRow = (p: Policy): Cell[] => [
    policyCell(p, byId, 'Through your employer'),
    { text: day(text(p, 'eb_risk_date_of_inception')) || '–' },
    { ...moneyCell(amount(p, 'eb_group_life_cover'), 'not counted'), tone: 'muted' },
    { ...moneyCell(amount(p, 'eb_group_disability')), tone: 'muted' },
    DASH,
    { ...moneyCell(amount(p, 'eb_group_ip_monthly')), tone: 'muted' },
    { text: 'Payroll', tone: 'muted' },
    updated(p),
  ];

  const foot: Cell[][] = [
    [
      { text: 'You hold' },
      { text: '' },
      moneyCell(totals.life),
      moneyCell(totals.disability),
      moneyCell(totals.severe),
      incomeCell(totals.incomeTemporary, totals.incomePermanent),
      moneyCell(totals.premium),
      { text: '' },
    ],
  ];
  if (needs) {
    const found = (type: string) => needs.find((x) => x.riskType === type && x.grossNeed > 0);
    const need = (type: string): Cell => {
      const x = found(type);
      if (!x) return DASH;
      return x.netShortfall > 0
        ? { text: money(x.grossNeed), sub: `${money(x.netShortfall)} short`, tone: 'short' }
        : { text: money(x.grossNeed), sub: 'Covered', tone: 'covered' };
    };
    // Income protection has two needs, one after the other, so what is short
    // is said for each: "R15,000 short, then R45,000 short".
    const incomeNeed = (): Cell => {
      const both = ['incomeProtectionTemporary', 'incomeProtectionPermanent'].flatMap(
        (type) => found(type) ?? [],
      );
      if (both.length === 0) return DASH;
      const once = (words: string[]) => [...new Set(words)].join(', then ');
      const short = both.some((x) => x.netShortfall > 0);
      return {
        text: once(both.map((x) => money(x.grossNeed))),
        sub: once(
          both.map((x) => (x.netShortfall > 0 ? `${money(x.netShortfall)} short` : 'covered')),
        ).replace(/^c/, 'C'),
        tone: short ? 'short' : 'covered',
      };
    };
    foot.push([
      { text: 'Your plan needs', sub: 'Your risk needs analysis' },
      { text: '' },
      need('life'),
      need('disability'),
      need('severeIllness'),
      incomeNeed(),
      { text: '' },
      { text: '' },
    ]);
  }

  const count = own.length + business.length + group.length;
  return {
    totals,
    table: {
      title: 'Risk cover',
      caption: caption(count, ['policy', 'policies'], `${money(totals.premium)} a month`),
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
        ...own.map((p) => row(p, true)),
        ...business.map((p) => row(p, false, 'Business cover')),
        ...group.map(groupRow),
      ],
      foot,
    },
  };
}

export function medicalTable(pols: Policy[], byId: Map<string, ProductHolding>): Built {
  const premium = pols.reduce((s, p) => s + amount(p, 'medical_aid_monthly_premium'), 0);
  return {
    totals: { premium },
    table: {
      title: 'Medical aid',
      caption: caption(pols.length, ['scheme', 'schemes'], `${money(premium)} a month`),
      columns: [
        { label: 'Scheme and plan', width: 0.24 },
        { label: 'Joined', width: 0.1 },
        { label: 'Plan type', width: 0.14 },
        { label: 'Hospital cover', width: 0.14 },
        { label: 'Dependants', width: 0.1, align: 'right' },
        { label: 'Savings a year', width: 0.09, align: 'right' },
        { label: 'Premium a month', width: 0.09, align: 'right' },
        { label: 'Updated', width: 0.1 },
      ],
      rows: pols.map((p) => [
        policyCell(p, byId),
        { text: day(text(p, 'medical_aid_date_of_inception')) || '–' },
        { text: text(p, 'medical_aid_plan_type') || '–' },
        { text: text(p, 'medical_aid_hospital_tariff') || '–' },
        { text: text(p, 'medical_aid_dependents') || '–' },
        moneyCell(amount(p, 'medical_aid_msa')),
        moneyCell(amount(p, 'medical_aid_monthly_premium')),
        updated(p),
      ]),
      foot: [],
    },
  };
}

const RETIREMENT_VALUE = [
  'retirement_fund_value',
  'retirement_current_value',
  'post_retirement_capital_value',
];

export function retirementTable(
  pols: Policy[],
  group: Policy[],
  byId: Map<string, ProductHolding>,
  plan: HomePlan,
): Built {
  const totals = {
    value: pols.reduce((s, p) => s + amount(p, ...RETIREMENT_VALUE), 0),
    projected: pols.reduce((s, p) => s + amount(p, 'retirement_estimated_maturity_value'), 0),
    premium: pols.reduce((s, p) => s + amount(p, 'retirement_monthly_contribution'), 0),
  };
  const row = (p: Policy): Cell[] => {
    // An annuity pays the client; that income is not something they pay.
    const income = amount(
      p,
      'post_retirement_drawdown_amount',
      'post_retirement_fixed_annuity_income',
    );
    const rises = amount(p, 'retirement_assumptions_escalation');
    return [
      policyCell(p, byId),
      {
        text:
          day(
            text(p, 'retirement_date_of_inception') ||
              text(p, 'post_retirement_date_of_inception') ||
              text(p, 'post_retirement_fixed_annuity_date_of_inception'),
          ) || '–',
      },
      moneyCell(amount(p, ...RETIREMENT_VALUE)),
      moneyCell(amount(p, 'retirement_estimated_maturity_value')),
      rises > 0 ? { text: `${rises}%` } : DASH,
      income > 0
        ? { text: money(income), sub: 'paid to you a month' }
        : moneyCell(amount(p, 'retirement_monthly_contribution')),
      updated(p),
    ];
  };
  const groupRow = (p: Policy): Cell[] => {
    const value = amount(p, 'eb_pension_fund_value') + amount(p, 'eb_provident_fund_value');
    const pays =
      amount(p, 'eb_retirement_contribution_employee') +
      amount(p, 'eb_retirement_contribution_employer');
    return [
      policyCell(p, byId, 'Through your employer'),
      { text: day(text(p, 'eb_retirement_date_of_inception')) || '–' },
      { ...moneyCell(value, 'not counted'), tone: 'muted' },
      DASH,
      { text: 'With salary', tone: 'muted' },
      { text: 'Payroll', sub: pays > 0 ? money(pays) : undefined, tone: 'muted' },
      updated(p),
    ];
  };

  const foot: Cell[][] = [
    [
      { text: 'You hold' },
      { text: '' },
      moneyCell(totals.value),
      moneyCell(totals.projected),
      { text: '' },
      moneyCell(totals.premium),
      { text: '' },
    ],
  ];
  const r = plan.retirement;
  if (r.reviewed && r.required) {
    const short = Math.max(0, r.required - (r.projected ?? 0));
    foot.push([
      { text: 'Your plan needs', sub: 'Your retirement needs analysis' },
      { text: '' },
      { text: '' },
      short > 0
        ? { text: money(r.required), sub: `${money(short)} short`, tone: 'short' }
        : { text: money(r.required), sub: 'On course', tone: 'covered' },
      { text: '' },
      r.extraMonthly
        ? { text: `${money(r.extraMonthly)} more`, sub: 'a month closes the gap' }
        : { text: '' },
      { text: '' },
    ]);
  }

  return {
    totals,
    table: {
      title: 'Retirement policies',
      caption: caption(
        pols.length + group.length,
        ['policy', 'policies'],
        `${money(totals.value)} today`,
      ),
      columns: [
        { label: 'Policy', width: 0.26 },
        { label: 'Started', width: 0.11 },
        { label: 'Value today', width: 0.13, align: 'right' },
        { label: 'Projected at retirement', width: 0.14, align: 'right' },
        { label: 'Rises yearly', width: 0.1, align: 'right' },
        { label: 'You pay a month', width: 0.15, align: 'right' },
        { label: 'Updated', width: 0.11 },
      ],
      rows: [...pols.map(row), ...group.map(groupRow)],
      foot,
    },
  };
}

export function investmentTable(pols: Policy[], byId: Map<string, ProductHolding>): Built {
  const value = (p: Policy) => amount(p, 'invest_current_value', 'invest_guaranteed_capital');
  // A "contribution" as large as the value is the lump sum that opened it (policyFields).
  const monthly = (p: Policy) => {
    const c = amount(p, 'invest_monthly_contribution');
    return c > 0 && (value(p) === 0 || c < value(p)) ? c : 0;
  };
  const totals = {
    value: pols.reduce((s, p) => s + value(p), 0),
    premium: pols.reduce((s, p) => s + monthly(p), 0),
  };
  return {
    totals,
    table: {
      title: 'Investment policies',
      caption: caption(pols.length, ['policy', 'policies'], `${money(totals.value)} today`),
      columns: [
        { label: 'Policy', width: 0.26 },
        { label: 'Started', width: 0.11 },
        { label: 'Value today', width: 0.13, align: 'right' },
        { label: 'Type', width: 0.15 },
        { label: 'Matures', width: 0.11 },
        { label: 'You pay a month', width: 0.13, align: 'right' },
        { label: 'Updated', width: 0.11 },
      ],
      rows: pols.map((p) => [
        policyCell(p, byId),
        {
          text:
            day(
              text(p, 'invest_date_of_inception') || text(p, 'invest_guaranteed_date_of_inception'),
            ) || '–',
        },
        moneyCell(value(p)),
        { text: text(p, 'invest_product_type') || '–' },
        {
          text:
            day(text(p, 'invest_maturity_date') || text(p, 'invest_guaranteed_maturity_date')) ||
            '–',
        },
        monthly(p) > 0
          ? { text: money(monthly(p)) }
          : {
              text: 'None',
              sub: amount(p, 'invest_monthly_contribution') ? 'Lump sum' : undefined,
              tone: 'muted',
            },
        updated(p),
      ]),
      foot: [
        [
          { text: 'You hold' },
          { text: '' },
          moneyCell(totals.value),
          { text: '' },
          { text: '' },
          moneyCell(totals.premium),
          { text: '' },
        ],
      ],
    },
  };
}

/** Holdings no table above covers: short-term, estate, tax and anything else. */
export const OTHER_BUCKETS = new Set(['shortTerm', 'estate', 'tax', 'other']);
const BUCKET_NAME: Record<string, string> = {
  shortTerm: 'Short-term insurance',
  estate: 'Estate planning',
  tax: 'Tax planning',
  other: 'Other',
};

export function otherTable(holdings: ProductHolding[]): Built {
  const premium = holdings.reduce((s, h) => s + (h.premium > 0 ? h.premium : 0), 0);
  return {
    totals: { premium },
    table: {
      title: 'Other policies',
      caption: caption(holdings.length, ['policy', 'policies'], `${money(premium)} a month`),
      columns: [
        { label: 'Policy', width: 0.34 },
        { label: 'Kind', width: 0.2 },
        { label: 'Value or cover', width: 0.16, align: 'right' },
        { label: 'Premium a month', width: 0.16, align: 'right' },
        { label: 'Updated', width: 0.14 },
      ],
      rows: holdings.map((h) => [
        {
          text: [h.provider, h.product].filter(Boolean).join(' '),
          sub: h.policyNumber && h.policyNumber !== '-' ? `Policy ${h.policyNumber}` : undefined,
        },
        { text: BUCKET_NAME[h.category] ?? 'Other' },
        moneyCell(h.value),
        moneyCell(h.premium),
        { text: day(h.updatedAt) || '–' },
      ]),
      foot: [],
    },
  };
}
