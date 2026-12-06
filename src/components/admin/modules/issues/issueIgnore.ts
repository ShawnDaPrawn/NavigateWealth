/**
 * Ignoring an issue: the rules that bring it back, what each one sends, and
 * how a stored rule reads. The lapse itself is decided in
 * `shared/quality/qualityIssues.ts` (`hasQualityIssueIgnoreLapsed`), which
 * the server and this screen both use.
 */
import { formatDay, pluralize } from './issuePresentation';
import type { QualityIssue, QualityIssueWorkflowUpdate } from './types';

/** `keep` leaves an ignored issue's rule as it is. */
export type IgnoreRule = 'keep' | 'never' | '7d' | '30d' | '10x' | '100x';

const RULE_DAYS: Partial<Record<IgnoreRule, number>> = { '7d': 7, '30d': 30 };
const RULE_TIMES: Partial<Record<IgnoreRule, number>> = { '10x': 10, '100x': 100 };

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** The rule a fresh response form starts on. */
export function initialIgnoreRule(issue: Pick<QualityIssue, 'status'>): IgnoreRule {
  return issue.status === 'ignored' ? 'keep' : 'never';
}

/**
 * The choices for one issue. Counting further occurrences only means
 * something for errors caught while the app runs: a CI finding is seen once a
 * run, however often the fault is hit.
 */
export function ignoreRuleOptions(
  issue: Pick<
    QualityIssue,
    'status' | 'source' | 'ignoreUntilAt' | 'ignoreUntilOccurrences' | 'occurrences'
  >,
): Array<{ value: IgnoreRule; label: string }> {
  const counted = issue.source === 'runtime-client' || issue.source === 'runtime-server';
  return [
    ...(issue.status === 'ignored'
      ? [{ value: 'keep' as const, label: `As it is: ${describeIgnoreRule(issue).toLowerCase()}` }]
      : []),
    { value: 'never', label: 'Never' },
    { value: '7d', label: 'If it happens after 7 days' },
    { value: '30d', label: 'If it happens after 30 days' },
    ...(counted
      ? [
          { value: '10x' as const, label: 'When it has happened 10 more times' },
          { value: '100x' as const, label: 'When it has happened 100 more times' },
        ]
      : []),
  ];
}

/** What a rule adds to the save. `keep` adds nothing, so the server keeps the stored rule. */
export function ignoreRulePayload(
  rule: IgnoreRule,
  issue: Pick<QualityIssue, 'occurrences'>,
  now = Date.now(),
): Pick<QualityIssueWorkflowUpdate, 'ignoreUntilAt' | 'ignoreUntilOccurrences'> {
  if (rule === 'keep') return {};
  const days = RULE_DAYS[rule];
  const times = RULE_TIMES[rule];
  return {
    ignoreUntilAt: days ? new Date(now + days * ONE_DAY_MS).toISOString() : null,
    ignoreUntilOccurrences: times ? Math.max(1, issue.occurrences || 1) + times : null,
  };
}

/** "For good", "Until it happens after 13 Dec 2026", "Until it has happened 1 244 times". */
export function describeIgnoreRule(
  issue: Pick<QualityIssue, 'ignoreUntilAt' | 'ignoreUntilOccurrences'>,
): string {
  if (issue.ignoreUntilOccurrences) {
    return `Until it has happened ${pluralize(issue.ignoreUntilOccurrences, 'time')}`;
  }
  if (issue.ignoreUntilAt) return `Until it happens after ${formatDay(issue.ignoreUntilAt)}`;
  return 'For good';
}
