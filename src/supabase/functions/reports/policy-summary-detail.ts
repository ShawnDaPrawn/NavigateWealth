/**
 * Pages 3 to 5 of the policy summary (design Report-3, -4 and -5), worked out
 * from the same records as the overview: each risk policy's schedule, the
 * retirement and investment policies with their beneficiaries and goals, and
 * where each policy pays on death. Pure: no I/O.
 *
 * On death, only a policy's death benefit counts: a risk policy's life cover,
 * a retirement or investment policy's value. It is split by the shares on
 * record. A beneficiary named "the estate" is paid to the estate; business
 * cover is paid under the agreement it funds; a policy with no beneficiary on
 * record (or the part of it that no share covers) is shown as that, because
 * the summary cannot say where it goes.
 *
 * @module reports/policy-summary-detail
 */
import { parseBeneficiaries, type BeneficiaryRow } from '../../../shared/beneficiaries.ts';
import { isBusinessPurpose } from '../../../shared/policyPurpose.ts';
import {
  ANNUITY_INCOME_KEYS,
  MATURITY_KEYS,
  PolicyReader,
  PRODUCT_KEYS,
  RISK_KEYS,
  VALUE_KEYS,
  policyNumberOf,
  premiumOf,
  text,
  type PolicySummaryInput,
  type SummaryGoalLink,
  type SummaryPolicy,
  type SummaryWills,
} from './policy-summary-model.ts';

const BENEFICIARY_TABLE = 'beneficiary_table';
const NOTES_TYPE = 'long_text';

export interface ScheduleBenefit {
  label: string;
  amount: number;
  /** Paid monthly (income protection). */
  monthly: boolean;
  /** The terms beside it, such as "1 month wait". */
  terms: string;
}

export interface RiskSchedule {
  id: string;
  provider: string;
  /** "Personal", "Buy and sell" and so on. */
  purpose: string;
  business: boolean;
  policyNumber: string;
  inception: string;
  /** The last provider update published to the policy, when there was one. */
  updatedFromProvider: string;
  premium: number | null;
  benefits: ScheduleBenefit[];
  beneficiaries: BeneficiaryRow[];
  /** An older free-text beneficiary entry that could not be read as rows. */
  beneficiaryText: string;
  notes: string;
}

export interface SavingsRow {
  id: string;
  provider: string;
  product: string;
  policyNumber: string;
  inception: string;
  value: number | null;
  /**
   * What a guaranteed investment pays out at maturity, when it has no
   * current value: printed "at maturity", never added to the totals.
   */
  maturity: number | null;
  /**
   * An annuity's monthly income, when it has no current value (a fixed
   * annuity): printed "pm income", never added to the totals.
   */
  income: number | null;
  contribution: number | null;
  /** Retirement only. */
  retirementAge: string;
  projected: number | null;
  /** Investments only: the goal it funds. */
  goal: SummaryGoalLink | null;
  beneficiaries: BeneficiaryRow[];
  beneficiaryText: string;
}

export interface SavingsSection {
  rows: SavingsRow[];
  totals: { value: number; contribution: number; projected: number };
}

export type Destination = 'beneficiary' | 'estate' | 'business' | 'none';

export interface ProceedsRow {
  policyId: string;
  /** "BrightRock life cover · 700056377". */
  policy: string;
  section: string;
  /** Risk policies only. */
  purpose: string;
  /** "Maria Francisco, spouse"; "No beneficiary on record". */
  paidTo: string;
  /** Percent, or null when no share applies. */
  share: number | null;
  amount: number;
  destination: Destination;
}

export interface PolicySummaryDetail {
  schedules: RiskSchedule[];
  retirement: SavingsSection;
  investments: SavingsSection;
  estate: {
    wills: SummaryWills;
    proceeds: ProceedsRow[];
    totals: Record<Destination, number> & { all: number };
    /** The business purposes paid, such as "Buy and sell". */
    businessPurposes: string[];
    /** How many policies pay (some part) to each destination. */
    policyCounts: Record<Destination, number>;
  };
}

/** "1 - Month" → "1 month wait"; anything else is printed as it is, with "wait". */
export function waitingText(value: unknown): string {
  const raw = text(value);
  if (!raw) return '';
  const match = /(\d+)\s*-?\s*(day|week|month|year)s?/i.exec(raw);
  if (!match) return `${raw} wait`;
  const count = Number(match[1]);
  return `${count} ${match[2].toLowerCase()}${count === 1 ? '' : 's'} wait`;
}

/** The newest published provider update, YYYY-MM-DD or the stored text. */
function lastProviderUpdate(policy: SummaryPolicy): string {
  const days = (policy.integrationSyncHistory ?? [])
    .map((entry) => text(entry?.publishedAt))
    .filter(Boolean)
    .sort();
  return days[days.length - 1] ?? '';
}

function riskSchedule(policy: SummaryPolicy, reader: PolicyReader): RiskSchedule {
  const purpose = reader.purpose();
  const wait = waitingText(reader.byKey(['risk_icb_waiting_period']));
  const candidates: Array<[string, string, boolean, string]> = [
    ['Life cover', RISK_KEYS.life, false, ''],
    ['Severe illness', RISK_KEYS.severeIllness, false, ''],
    ['Capital disability', RISK_KEYS.disability, false, ''],
    ['Income protection, temporary', RISK_KEYS.incomeProtection, true, wait],
    ['Income protection, permanent', 'risk_permanent_icb', true, wait],
  ];
  const benefits: ScheduleBenefit[] = [];
  for (const [label, key, monthly, terms] of candidates) {
    const amount = reader.amount([key]);
    if (amount) benefits.push({ label, amount, monthly, terms });
  }
  const parsed = parseBeneficiaries(reader.ofType(BENEFICIARY_TABLE));
  return {
    id: policy.id,
    provider: policy.providerName.trim(),
    purpose,
    business: isBusinessPurpose(purpose),
    policyNumber: policyNumberOf(reader),
    inception: reader.inception(),
    updatedFromProvider: lastProviderUpdate(policy),
    premium: premiumOf(reader),
    benefits,
    beneficiaries: parsed.rows,
    beneficiaryText: parsed.text,
    notes: text(reader.ofType(NOTES_TYPE)),
  };
}

function savingsRow(
  policy: SummaryPolicy,
  reader: PolicyReader,
  goal: SummaryGoalLink | null,
): SavingsRow {
  const parsed = parseBeneficiaries(reader.ofType(BENEFICIARY_TABLE));
  const value = reader.amount(VALUE_KEYS);
  return {
    id: policy.id,
    provider: policy.providerName.trim(),
    product:
      text(reader.byKey(PRODUCT_KEYS)) || text(reader.byName(/product|fund type|plan type/i)),
    policyNumber: policyNumberOf(reader),
    inception: reader.inception(),
    value,
    maturity: value === null ? reader.amount(MATURITY_KEYS) : null,
    income: value === null ? reader.amount(ANNUITY_INCOME_KEYS) : null,
    contribution: premiumOf(reader),
    retirementAge: text(reader.byKey(['retirement_age'])),
    projected: reader.amount(['retirement_estimated_maturity_value']),
    goal,
    beneficiaries: parsed.rows,
    beneficiaryText: parsed.text,
  };
}

function savingsSection(rows: SavingsRow[]): SavingsSection {
  const sum = (pick: (row: SavingsRow) => number | null) =>
    rows.reduce((total, row) => total + (pick(row) ?? 0), 0);
  return {
    rows,
    totals: {
      value: sum((row) => row.value),
      contribution: sum((row) => row.contribution),
      projected: sum((row) => row.projected),
    },
  };
}

const isEstate = (row: BeneficiaryRow) =>
  /^(the\s+)?(deceased\s+)?estate$/i.test(row.name.trim()) ||
  /^(the\s+)?estate$/i.test(row.relationship.trim());

const round2 = (amount: number) => Math.round(amount * 100) / 100;

/** "Maria Francisco, spouse"; business cover is paid to the name alone. */
function payee(row: BeneficiaryRow, business: boolean): string {
  if (isEstate(row)) return 'The estate';
  const name = row.name || 'Unnamed beneficiary';
  return business || !row.relationship ? name : `${name}, ${row.relationship.toLowerCase()}`;
}

/** One policy's death benefit, split by the shares on record. */
function proceedsOf(
  base: Omit<ProceedsRow, 'paidTo' | 'share' | 'amount' | 'destination'>,
  amount: number,
  beneficiaries: BeneficiaryRow[],
  business: boolean,
): ProceedsRow[] {
  const none = (share: number | null, rest: number): ProceedsRow => ({
    ...base,
    paidTo: 'No beneficiary on record',
    share,
    amount: round2(rest),
    destination: business ? 'business' : 'none',
  });
  if (beneficiaries.length === 0) return [none(null, amount)];

  // Shares that add up to more than the whole cannot be paid as recorded:
  // the benefit is shown once, as not captured, with what the shares say.
  const recorded = beneficiaries.reduce((sum, row) => sum + (row.share ?? 0), 0);
  if (recorded > 100.005) {
    return [
      {
        ...none(null, amount),
        paidTo: `Shares on record add up to ${round2(recorded)}%`,
      },
    ];
  }

  // No shares given: equal parts.
  const shares = beneficiaries.every((row) => row.share === null)
    ? beneficiaries.map(() => 100 / beneficiaries.length)
    : beneficiaries.map((row) => row.share ?? 0);
  const rows: ProceedsRow[] = beneficiaries.map((row, index) => ({
    ...base,
    paidTo: payee(row, business),
    share: round2(shares[index]),
    amount: round2((amount * shares[index]) / 100),
    destination: business ? 'business' : isEstate(row) ? 'estate' : 'beneficiary',
  }));
  const covered = shares.reduce((sum, share) => sum + share, 0);
  if (covered < 99.995) rows.push(none(round2(100 - covered), (amount * (100 - covered)) / 100));
  return rows;
}

function countPolicies(proceeds: ProceedsRow[]): Record<Destination, number> {
  const seen: Record<Destination, Set<string>> = {
    beneficiary: new Set(),
    estate: new Set(),
    business: new Set(),
    none: new Set(),
  };
  for (const row of proceeds) seen[row.destination].add(row.policyId);
  return {
    beneficiary: seen.beneficiary.size,
    estate: seen.estate.size,
    business: seen.business.size,
    none: seen.none.size,
  };
}

const lowerFirst = (value: string) =>
  /^[A-Z][a-z]/.test(value) ? value.charAt(0).toLowerCase() + value.slice(1) : value;

const policyLabel = (provider: string, product: string, policyNumber: string) =>
  [[provider, lowerFirst(product)].filter(Boolean).join(' '), policyNumber]
    .filter(Boolean)
    .join(' · ');

const RETIREMENT = [
  'retirement_planning',
  'retirement_pre',
  'retirement_post',
  'retirement_post_fixed',
];
const INVESTMENT = ['investments', 'investments_voluntary', 'investments_guaranteed'];

export function buildPolicySummaryDetail(input: PolicySummaryInput): PolicySummaryDetail {
  const active = input.policies
    .filter((policy) => !policy.archived)
    .sort((a, b) => a.providerName.localeCompare(b.providerName));
  const readerOf = (policy: SummaryPolicy) =>
    new PolicyReader(policy, input.fieldsByCategory[policy.categoryId] ?? []);

  const schedules: RiskSchedule[] = [];
  const retirement: SavingsRow[] = [];
  const investments: SavingsRow[] = [];
  for (const policy of active) {
    const reader = readerOf(policy);
    if (policy.categoryId === 'risk_planning') schedules.push(riskSchedule(policy, reader));
    else if (RETIREMENT.includes(policy.categoryId))
      retirement.push(savingsRow(policy, reader, null));
    else if (INVESTMENT.includes(policy.categoryId))
      investments.push(savingsRow(policy, reader, input.goalLinks?.[policy.id] ?? null));
  }
  // Personal cover first, as page 2 lists it.
  schedules.sort((a, b) => Number(a.business) - Number(b.business));

  const proceeds: ProceedsRow[] = [];
  for (const schedule of schedules) {
    const life = schedule.benefits.find((benefit) => benefit.label === 'Life cover');
    if (!life) continue;
    proceeds.push(
      ...proceedsOf(
        {
          policyId: schedule.id,
          policy: policyLabel(schedule.provider, 'life cover', schedule.policyNumber),
          section: 'Risk planning',
          purpose: schedule.purpose || 'Personal',
        },
        life.amount,
        schedule.beneficiaries,
        schedule.business,
      ),
    );
  }
  for (const [rows, section] of [
    [retirement, 'Retirement planning'],
    [investments, 'Investments'],
  ] as const) {
    for (const row of rows) {
      if (!row.value) continue;
      proceeds.push(
        ...proceedsOf(
          {
            policyId: row.id,
            policy: policyLabel(row.provider, row.product, row.policyNumber),
            section,
            purpose: '',
          },
          row.value,
          row.beneficiaries,
          false,
        ),
      );
    }
  }

  // What the summary cannot place goes last, as the design lists it.
  proceeds.sort((a, b) => Number(a.destination === 'none') - Number(b.destination === 'none'));

  const totals = { beneficiary: 0, estate: 0, business: 0, none: 0, all: 0 };
  for (const row of proceeds) {
    totals[row.destination] = round2(totals[row.destination] + row.amount);
    totals.all = round2(totals.all + row.amount);
  }

  return {
    schedules,
    retirement: savingsSection(retirement),
    investments: savingsSection(investments),
    estate: {
      wills: input.wills ?? { last: null, living: null },
      proceeds,
      totals,
      businessPurposes: [
        ...new Set(schedules.filter((s) => s.business && s.purpose).map((s) => s.purpose)),
      ],
      policyCounts: countPolicies(proceeds),
    },
  };
}
