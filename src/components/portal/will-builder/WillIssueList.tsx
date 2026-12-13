/**
 * What the rules say about the answers on one step: something to fix before
 * a will can be drafted, a reason an adviser will read it first, or
 * something worth knowing.
 */
import { AlertCircle, Info, UserCheck } from 'lucide-react';

import type { WillIssue, WillIssueSeverity } from '../../../shared/wills/issues';
import { cn } from '../../ui/utils';

const LOOK: Record<
  WillIssueSeverity,
  { box: string; icon: typeof Info; tone: string; word: string }
> = {
  blocker: {
    box: 'border-red-200 bg-red-50',
    icon: AlertCircle,
    tone: 'text-red-700',
    word: 'To fix',
  },
  review: {
    box: 'border-amber-200 bg-amber-50',
    icon: UserCheck,
    tone: 'text-amber-700',
    word: 'An adviser will read your will first',
  },
  warning: {
    box: 'border-amber-200 bg-amber-50/60',
    icon: AlertCircle,
    tone: 'text-amber-700',
    word: 'Worth knowing',
  },
  info: { box: 'border-gray-200 bg-gray-50', icon: Info, tone: 'text-gray-500', word: 'Note' },
};

const ORDER: WillIssueSeverity[] = ['blocker', 'review', 'warning', 'info'];

export function WillIssueList({ issues }: { issues: readonly WillIssue[] }) {
  if (issues.length === 0) return null;
  const sorted = [...issues].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
  return (
    <ul className="space-y-2" aria-label="About your answers">
      {sorted.map((issue, index) => {
        const look = LOOK[issue.severity];
        const Icon = look.icon;
        return (
          <li
            key={`${issue.code}-${issue.subjectId ?? index}`}
            className={cn('flex gap-3 rounded-xl border px-3.5 py-3', look.box)}
          >
            <Icon className={cn('mt-0.5 size-5 shrink-0', look.tone)} aria-hidden="true" />
            <div className="min-w-0 text-sm">
              <p className={cn('text-xs font-semibold uppercase tracking-wide', look.tone)}>
                {look.word}
              </p>
              <p className="mt-0.5 font-medium text-gray-900">{issue.title}</p>
              <p className="mt-0.5 text-gray-700">{issue.detail}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
