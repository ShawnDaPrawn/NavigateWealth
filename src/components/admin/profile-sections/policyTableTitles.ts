/**
 * What the policy tables on a client's file are headed, by category. A policy
 * filed under a parent category, as older ones are, stands in the first table.
 */
export const POLICY_TABLE_TITLES = {
  retirement_planning: 'Pre-retirement',
  retirement_pre: 'Pre-retirement',
  retirement_post: 'Post-retirement (living annuity)',
  retirement_post_fixed: 'Post-retirement (fixed annuity)',
  investments: 'Voluntary investments',
  investments_voluntary: 'Voluntary investments',
  investments_guaranteed: 'Guaranteed investments',
} as const;

/** The table a policy stands in; nothing for a category that has only one. */
export function policyTableTitle(categoryId: unknown): string | undefined {
  return (POLICY_TABLE_TITLES as Record<string, string>)[String(categoryId)];
}
