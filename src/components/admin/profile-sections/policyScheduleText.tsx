/** Small pieces of text a policy's schedule and summary draw. */
import React from 'react';
import { CheckCircle } from 'lucide-react';
import type { LinkedGoalStatus, SchemaField } from './PolicyTable';
import { formatDay, formatRand } from '../../../shared/formatting/format';

/** A heading of three words or more on two balanced lines, so a column stays narrow. */
export function twoLineLabel(label: string): React.ReactNode {
  const words = label.split(/\s+/);
  if (words.length < 3) return label;
  let cut = 1;
  let best = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const diff = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
    if (diff < best) {
      best = diff;
      cut = i;
    }
  }
  return (
    <>
      {words.slice(0, cut).join(' ')}
      <br />
      {words.slice(cut).join(' ')}
    </>
  );
}

/** What the linked goal says about one of the policy's values (Investments). */
export function goalHint(field: SchemaField, linkedGoal: LinkedGoalStatus | undefined) {
  if (!linkedGoal) return null;
  const label = field.label || field.name || '';

  // Maturity value (the goal's target amount)
  if (
    field.keyId === 'invest_maturity_value' ||
    field.id === 'invest_maturity_value' ||
    label === 'Estimated Maturity Value' ||
    label === 'Est Maturity Value'
  ) {
    return (
      <span className="ds-meta">
        Goal:{' '}
        <span className="font-semibold text-blue-700">
          {formatRand(Number(linkedGoal.targetAmount))}
        </span>
      </span>
    );
  }
  // Maturity date (the goal's date)
  if (
    (field.keyId === 'invest_maturity_date' ||
      field.id === 'invest_maturity_date' ||
      label === 'Maturity Date') &&
    linkedGoal.targetDate
  ) {
    return (
      <span className="ds-meta">
        Goal:{' '}
        <span className="font-semibold text-blue-700">{formatDay(linkedGoal.targetDate)}</span>
      </span>
    );
  }
  // Premium (the contribution the goal needs)
  if (
    field.keyId === 'invest_monthly_contribution' ||
    field.id === 'invest_premium' ||
    label === 'Premium'
  ) {
    return (linkedGoal.requiredMonthly ?? 0) > 0 ? (
      <span className="inline-block rounded border border-red-100 bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-700">
        +{formatRand(Math.round(linkedGoal.requiredMonthly ?? 0))} /pm req
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700">
        <CheckCircle className="h-3 w-3" aria-hidden="true" /> On Track
      </span>
    );
  }
  return null;
}
