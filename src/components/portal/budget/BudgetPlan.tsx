/**
 * The client's budget in their profile: where take-home pay goes each month,
 * against the 50/30/20 guide (design: `Budget`).
 *
 * The client types their own lines straight into the Needs, Wants and Savings
 * tables; the profile's Save button keeps them (`budgetExpenses`). Policy
 * premiums and debt repayments the platform already knows are listed with
 * their source and count in the totals, but are changed where they are
 * recorded, never here. The admin client profile still uses `BudgetingPage`.
 *
 * Guidelines refs: §8.5 (no filler), §8.7 (phone and desktop equal), §8.8 (44px)
 */
import { useMemo, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import type { KnownBudgetExpense } from '@/shared/budget/knownBudgetExpenses';
import { deriveLiabilityBudgetExpenses } from '@/shared/budget/knownBudgetExpenses';
import {
  budgetSplit,
  knownSource,
  type BudgetGroup,
  type OwnBudgetLine,
} from '@/shared/budget/budgetSplit';

export interface BudgetPlanProps {
  netIncome: unknown;
  policyExpenses?: KnownBudgetExpense[];
  profileData: { budgetExpenses?: unknown; liabilities?: unknown };
  handleInputChange: (field: 'budgetExpenses', value: OwnBudgetLine[]) => void;
  /** Opens the section where take-home pay is entered. */
  onEditIncome: () => void;
}

const CARD = 'overflow-hidden rounded-lg border border-gray-200 bg-white min-w-0';
const INPUT =
  'min-h-[44px] min-w-0 rounded border border-[#8c8577] bg-white px-3 text-base text-gray-900';
const ICON_BUTTON =
  'inline-flex size-[44px] shrink-0 items-center justify-center rounded text-gray-600 hover:bg-gray-100 hover:text-red-700';
const BAR: Record<string, string> = {
  needs: 'bg-[#0d1626]',
  wants: 'bg-[#6d28d9]',
  savings: 'bg-[#15803d]',
};

const money = (n: number) => formatCurrencyWhole(n);

function ownLines(value: unknown): OwnBudgetLine[] {
  return Array.isArray(value) ? (value as OwnBudgetLine[]) : [];
}

function parseAmount(text: string): number {
  const n = Number(text.replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Holds what the client types ("12.", "0.5") and saves the number it reads
 * as; the text follows the saved amount only when something else changes it.
 */
function AmountInput({
  label,
  amount,
  onAmount,
}: {
  label: string;
  amount: number;
  onAmount: (amount: number) => void;
}) {
  const [text, setText] = useState(amount ? String(amount) : '');
  const shown = parseAmount(text) === (amount || 0) ? text : amount ? String(amount) : '';
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={shown}
      placeholder="0"
      onChange={(e) => {
        setText(e.target.value);
        onAmount(parseAmount(e.target.value));
      }}
      className={`${INPUT} w-28 text-right tabular-nums sm:w-36`}
    />
  );
}

function GroupTable({
  group,
  known,
  onChange,
  onAdd,
  onRemove,
  focusId,
}: {
  group: BudgetGroup;
  known: KnownBudgetExpense[];
  onChange: (id: string, patch: Partial<OwnBudgetLine>) => void;
  onAdd: () => void;
  onRemove: (line: OwnBudgetLine) => void;
  focusId: React.MutableRefObject<string | null>;
}) {
  const sameAs = (line: OwnBudgetLine) =>
    line.amount > 0 ? known.find((k) => Math.abs(k.amount - line.amount) < 1) : undefined;
  return (
    <section aria-labelledby={`budget-${group.key}`} className={CARD}>
      <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-2 sm:px-5">
        <h3 id={`budget-${group.key}`} className="text-base font-semibold text-gray-900">
          {group.label}
        </h3>
        <button
          type="button"
          onClick={onAdd}
          aria-label={`Add a line to ${group.label}`}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded px-2 text-sm font-medium text-[#6d28d9] hover:bg-[#f5f3ff]"
        >
          <Plus aria-hidden="true" className="size-4" />
          Add a line
        </button>
      </div>
      <ul className="divide-y divide-gray-100">
        {group.own.map((line) => {
          const duplicate = sameAs(line);
          return (
            <li key={line.id} className="flex flex-col gap-1 px-4 py-2 sm:px-5">
              <div className="flex items-center gap-2">
                <input
                  ref={(el) => {
                    if (el && focusId.current === line.id) {
                      el.focus();
                      focusId.current = null;
                    }
                  }}
                  aria-label={`${group.label} line`}
                  value={line.description}
                  placeholder="What it is for"
                  onChange={(e) => onChange(line.id, { description: e.target.value })}
                  className={`${INPUT} flex-1`}
                />
                <AmountInput
                  label={`${line.description || `${group.label} line`}, a month in rand`}
                  amount={line.amount}
                  onAmount={(amount) => onChange(line.id, { amount })}
                />
                <button
                  type="button"
                  className={ICON_BUTTON}
                  aria-label={`Remove ${line.description || 'this line'}`}
                  onClick={() => onRemove(line)}
                >
                  <Trash2 aria-hidden="true" className="size-5" />
                </button>
              </div>
              {duplicate && (
                <p className="text-xs text-amber-800">
                  Same amount as {duplicate.description}, which is already counted. Remove this line
                  if it is the same.
                </p>
              )}
            </li>
          );
        })}
        {group.known.map((line) => (
          <li key={line.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <div className="flex min-w-0 flex-1 flex-col wrap-anywhere">
              <span className="text-sm text-gray-900">{line.description}</span>
              <span className="text-xs text-gray-500">
                {knownSource(line)} · {line.detail}
              </span>
            </div>
            <span className="text-sm text-gray-900 tabular-nums">{money(line.amount)}</span>
          </li>
        ))}
        {group.own.length === 0 && group.known.length === 0 && (
          <li className="px-4 py-3 text-sm text-gray-600 sm:px-5">Nothing here yet.</li>
        )}
      </ul>
      <div className="flex items-center justify-between border-t border-gray-200 bg-gray-50 px-4 py-2 text-sm font-semibold text-gray-900 sm:px-5">
        <span>Total</span>
        <span className="tabular-nums">{money(group.total)}</span>
      </div>
    </section>
  );
}

export function BudgetPlan({
  netIncome,
  policyExpenses,
  profileData,
  handleInputChange,
  onEditIncome,
}: BudgetPlanProps) {
  const own = ownLines(profileData.budgetExpenses);
  const liabilities = profileData.liabilities;
  const known = useMemo(
    () => [...deriveLiabilityBudgetExpenses(liabilities), ...(policyExpenses ?? [])],
    [liabilities, policyExpenses],
  );
  const split = budgetSplit(netIncome, own, known);
  const focusId = useRef<string | null>(null);

  const save = (next: OwnBudgetLine[]) => handleInputChange('budgetExpenses', next);
  const add = (category: OwnBudgetLine['category']) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    focusId.current = id;
    save([...own, { id, description: '', amount: 0, category }]);
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl text-gray-900" style={{ fontFamily: 'var(--nw-font-serif)' }}>
          Budget
        </h2>
        <p className="text-sm text-gray-600">
          Where your take-home pay goes each month, against the 50/30/20 guide. Save your changes
          with the profile’s Save button.
        </p>
      </header>

      <section aria-label="Your budget at a glance" className={`${CARD} p-4 sm:p-5`}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-medium uppercase tracking-wide text-gray-500">
              Take-home pay
            </span>
            {split.takeHome > 0 ? (
              <>
                <span className="text-xl text-gray-900 tabular-nums">{money(split.takeHome)}</span>
                <span className="text-xs text-gray-500">From your personal details</span>
              </>
            ) : (
              <button
                type="button"
                onClick={onEditIncome}
                className="inline-flex min-h-[44px] items-center self-start text-sm font-medium text-[#6d28d9] hover:underline"
              >
                Add your take-home pay
              </button>
            )}
          </div>
          {split.groups.map((group) => (
            <div key={group.key} className="flex flex-col gap-0.5">
              <span className="text-xs font-medium uppercase tracking-wide text-gray-500">
                {group.label}
              </span>
              <span className="text-xl text-gray-900 tabular-nums">{money(group.total)}</span>
              <span className="text-xs text-gray-600">
                {group.share === null ? '' : `${group.share}% `}against a guide of {group.guide}%
              </span>
            </div>
          ))}
        </div>
        {split.takeHome > 0 && split.total > 0 && (
          <>
            <div
              className="mt-4 flex h-3 overflow-hidden rounded bg-gray-100"
              role="img"
              aria-label={split.groups
                .map((g) => `${g.label} ${g.share}% of take-home pay`)
                .join(', ')}
            >
              {split.groups.map((group) => (
                <div
                  key={group.key}
                  className={BAR[group.key]}
                  style={{
                    width: `${Math.min(100, (group.total / Math.max(split.takeHome, split.total)) * 100)}%`,
                  }}
                />
              ))}
            </div>
            <p className="mt-3 text-sm text-gray-700">
              {split.left >= 0
                ? `Your budget leaves ${money(split.left)} a month of your take-home pay unallocated.`
                : `Your budget is ${money(-split.left)} a month more than your take-home pay.`}
            </p>
          </>
        )}
      </section>

      <div className="flex flex-col gap-4">
        {split.groups.map((group) => (
          <GroupTable
            key={group.key}
            group={group}
            known={known}
            focusId={focusId}
            onAdd={() => add(group.key)}
            onRemove={(line) => save(own.filter((l) => l.id !== line.id))}
            onChange={(id, patch) =>
              save(own.map((line) => (line.id === id ? { ...line, ...patch } : line)))
            }
          />
        ))}
      </div>

      <p className="text-xs text-gray-500">
        The 50/30/20 guide is a rule of thumb, not advice: about 50% of take-home pay on needs, 30%
        on wants and 20% on savings.
      </p>
    </div>
  );
}
