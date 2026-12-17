import { describe, expect, it } from 'vitest';
import { budgetSplit, knownSource, type OwnBudgetLine } from '../budgetSplit';
import type { KnownBudgetExpense } from '../knownBudgetExpenses';

const own: OwnBudgetLine[] = [
  { id: 'a', description: 'Groceries', amount: 7_200, category: 'needs' },
  { id: 'b', description: 'Eating out', amount: 3_800, category: 'wants' },
  { id: 'c', description: 'Emergency fund', amount: 4_000, category: 'savings' },
];
const known: KnownBudgetExpense[] = [
  {
    id: 'p1',
    description: 'Discovery',
    detail: 'Life premium',
    amount: 1_480,
    category: 'needs',
    source: 'policy',
  },
  {
    id: 'l1',
    description: 'Home loan',
    detail: 'Repayment',
    amount: 15_400,
    category: 'needs',
    source: 'liability',
  },
];

describe('budgetSplit', () => {
  it('counts the client’s lines and the known premiums and repayments, as shares of take-home pay', () => {
    const split = budgetSplit(40_000, own, known);
    expect(split.groups.map((g) => [g.key, g.total, g.share, g.guide])).toEqual([
      ['needs', 24_080, 60, 50],
      ['wants', 3_800, 10, 30],
      ['savings', 4_000, 10, 20],
    ]);
    expect(split.total).toBe(31_880);
    expect(split.left).toBe(8_120);
  });

  it('lists known lines largest first and keeps the client’s own lines in their order', () => {
    const needs = budgetSplit(40_000, own, known).groups[0];
    expect(needs.known.map((l) => l.id)).toEqual(['l1', 'p1']);
    expect(needs.own.map((l) => l.id)).toEqual(['a']);
  });

  it('gives no share without take-home pay, and shows an over-budget as negative', () => {
    expect(budgetSplit(undefined, own, known).groups.every((g) => g.share === null)).toBe(true);
    expect(budgetSplit('20000', own, known).left).toBe(-11_880);
  });

  it('ignores a line with no usable amount', () => {
    const split = budgetSplit(
      10_000,
      [{ id: 'x', description: '', amount: Number.NaN, category: 'wants' }],
      [],
    );
    expect(split.total).toBe(0);
  });

  it('names where a known line comes from', () => {
    expect(knownSource(known[0])).toBe('From your policies');
    expect(knownSource(known[1])).toBe('From your debts');
  });
});
