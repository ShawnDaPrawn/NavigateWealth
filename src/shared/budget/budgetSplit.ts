/**
 * How a client's monthly budget splits between needs, wants and savings,
 * against the 50/30/20 guide, from their take-home pay.
 *
 * Two kinds of line go in: the lines the client typed into their budget
 * (`budgetExpenses`, saved on the profile), and the lines the platform already
 * knows (policy premiums and debt repayments, `knownBudgetExpenses.ts`), which
 * are derived each time and never saved. Both count towards the totals, as on
 * the adviser's view of the same budget.
 */
import {
  deriveLiabilityBudgetExpenses,
  type BudgetCategory,
  type KnownBudgetExpense,
} from './knownBudgetExpenses';

export interface OwnBudgetLine {
  id: string;
  description: string;
  amount: number;
  category: BudgetCategory;
}

/** The lines a profile saved under `budgetExpenses`; none when it holds no list. */
export function ownBudgetLines(value: unknown): OwnBudgetLine[] {
  return Array.isArray(value) ? (value as OwnBudgetLine[]) : [];
}

export const BUDGET_GUIDE: ReadonlyArray<{ key: BudgetCategory; label: string; guide: number }> = [
  { key: 'needs', label: 'Needs', guide: 50 },
  { key: 'wants', label: 'Wants', guide: 30 },
  { key: 'savings', label: 'Savings', guide: 20 },
];

export interface BudgetGroup {
  key: BudgetCategory;
  label: string;
  /** The guide's share of take-home pay, in percent. */
  guide: number;
  /** The client's own lines, in the order they entered them. */
  own: OwnBudgetLine[];
  /** Premiums and repayments the platform knows, largest first. */
  known: KnownBudgetExpense[];
  total: number;
  /** Share of take-home pay in whole percent, or null without take-home pay. */
  share: number | null;
}

export interface BudgetSplit {
  takeHome: number;
  groups: BudgetGroup[];
  total: number;
  /** Take-home pay the budget leaves unallocated; negative when it is over. */
  left: number;
}

const amountOf = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function budgetSplit(
  takeHomePay: unknown,
  own: ReadonlyArray<OwnBudgetLine>,
  known: ReadonlyArray<KnownBudgetExpense>,
): BudgetSplit {
  const takeHome = amountOf(takeHomePay);
  const groups = BUDGET_GUIDE.map(({ key, label, guide }) => {
    const mine = own.filter((line) => line.category === key);
    const theirs = known
      .filter((line) => line.category === key)
      .sort((a, b) => b.amount - a.amount);
    const total =
      mine.reduce((sum, line) => sum + amountOf(line.amount), 0) +
      theirs.reduce((sum, line) => sum + amountOf(line.amount), 0);
    return {
      key,
      label,
      guide,
      own: mine,
      known: theirs,
      total,
      share: takeHome > 0 ? Math.round((total / takeHome) * 100) : null,
    };
  });
  const total = groups.reduce((sum, group) => sum + group.total, 0);
  return { takeHome, groups, total, left: takeHome - total };
}

/** Home and the downloadable report use the same income and known expenses. */
export function profileBudget(
  profile:
    | {
        netIncome?: unknown;
        netMonthlyIncome?: unknown;
        budgetExpenses?: unknown;
        liabilities?: unknown;
      }
    | null
    | undefined,
  policies: readonly KnownBudgetExpense[] = [],
): BudgetSplit {
  return budgetSplit(
    profile?.netIncome ?? profile?.netMonthlyIncome,
    ownBudgetLines(profile?.budgetExpenses),
    [...deriveLiabilityBudgetExpenses(profile?.liabilities), ...policies],
  );
}

/** "From your policies" or "From your debts", for a line the platform knows. */
export function knownSource(line: KnownBudgetExpense): string {
  return line.source === 'policy' ? 'From your policies' : 'From your debts';
}
