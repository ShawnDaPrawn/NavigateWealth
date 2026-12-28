/**
 * Group Matcher - Evaluates client membership based on filter criteria
 *
 * §5.4 — Consistent filter evaluation for communication groups.
 *
 * Filter types match the GroupFilterConfig from communication-types.ts:
 * - Range filters (netWorth, age, income, dependants, retirementAge) use { min?, max? } objects
 * - String filters (gender, country, maritalStatus, employmentStatus, occupation) use string[]
 * - Product filters use { provider?, type? } objects matched against client product data
 *
 * What a client's record says about each of them: group-matcher-profile.ts.
 */

import { sameAnswer } from '../../../shared/client-profile/profileAnswers.ts';
import { filledRules, hasRules } from '../../../shared/communication/groupRules.ts';
import type { GroupFilterConfig } from './communication-types.ts';

export interface MatcherClient {
  id: string;
  /** Display only (group preview); not used for matching. */
  firstName?: string;
  lastName?: string;
  email?: string;
  gender?: string;
  /** The country of the client's nationality. */
  country?: string;
  /** Rand a month. */
  income?: number;
  /** Job titles and trades, in the client's own words. */
  occupations?: string[];
  dependants?: number;
  retirementAge?: number;
  age?: number;
  maritalStatus?: string;
  employmentStatus?: string;
  netWorth?: number;
  /** Product associations: provider name + product type */
  products?: Array<{ provider?: string; type?: string }>;
  [key: string]: unknown;
}

interface MatcherGroup {
  id: string;
  name: string;
  type?: string;
  filterConfig?: GroupFilterConfig;
  clientIds?: string[];
  manualClientIds?: string[];
  externalContacts?: unknown[];
  clientCount?: number;
  [key: string]: unknown;
}

/**
 * Check if a numeric value falls within any of the given { min?, max? } ranges.
 * Uses OR logic: passes if the value matches ANY range.
 */
function matchesRangeFilter(
  value: number | undefined,
  ranges: Array<{ min?: number; max?: number }>,
): boolean {
  // If client has no value for this field, they don't match range filters
  if (value === undefined || value === null) return false;

  return ranges.some((range) => {
    const min = range.min ?? -Infinity;
    const max = range.max ?? Infinity;
    return value >= min && value <= max;
  });
}

const SINGLE_ANSWERS = [
  ['genderFilters', 'gender'],
  ['countryFilters', 'country'],
  ['maritalStatusFilters', 'maritalStatus'],
  ['employmentStatusFilters', 'employmentStatus'],
] as const;

const FIGURES = [
  ['netWorthFilters', 'netWorth'],
  ['ageFilters', 'age'],
  ['incomeFilters', 'income'],
  ['dependantCountFilters', 'dependants'],
  ['retirementAgeFilters', 'retirementAge'],
] as const;

const wordsOf = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

/** Whether a job title names this job: a "Senior Software Engineer" is an "Engineer". */
function isJob(title: string, job: string): boolean {
  // "Artist/Creative" is either of the two.
  return job.split('/').some((name) => wordsOf(title).includes(wordsOf(name)));
}

/**
 * Check if a client matches a group's filter configuration.
 * All active filter categories must pass (AND logic between categories).
 * Within a category, multiple values use OR logic.
 */
export function clientMatchesFilters(client: MatcherClient, config: GroupFilterConfig): boolean {
  const filterConfig = filledRules(config);
  if (Object.keys(filterConfig).length === 0) {
    return false; // No active filters = manual group, don't auto-assign
  }

  // One answer out of a list, looked up by what it means: the record may hold
  // "life-partner" where the rule says "Life Partner".
  for (const [rule, answer] of SINGLE_ANSWERS) {
    const wanted = filterConfig[rule];
    if (wanted && !wanted.some((choice) => sameAnswer(choice, client[answer]))) return false;
  }

  const jobs = filterConfig.occupationFilters;
  if (jobs && !jobs.some((job) => client.occupations?.some((title) => isJob(title, job)))) {
    return false;
  }

  for (const [rule, figure] of FIGURES) {
    const ranges = filterConfig[rule];
    if (ranges && !matchesRangeFilter(client[figure], ranges)) return false;
  }

  // Product filter — matches against client.products array
  // OR logic: client must have at least one product matching ANY filter rule
  if (filterConfig.productFilters?.length) {
    if (!client.products || client.products.length === 0) return false;

    const matchesAnyProductRule = filterConfig.productFilters.some((rule) => {
      return client.products!.some((product) => {
        // If a provider is specified in the rule, the product must match it
        if (rule.provider && product.provider) {
          if (rule.provider.toLowerCase() !== product.provider.toLowerCase()) return false;
        } else if (rule.provider && !product.provider) {
          return false;
        }

        // If a type is specified in the rule, the product must match it
        if (rule.type && product.type) {
          if (rule.type.toLowerCase() !== product.type.toLowerCase()) return false;
        } else if (rule.type && !product.type) {
          return false;
        }

        return true; // All specified rule fields matched
      });
    });

    if (!matchesAnyProductRule) return false;
  }

  // All active filters passed
  return true;
}

/**
 * Recalculate membership for all dynamic groups based on current client data.
 * Manual groups (no active filters) are left unchanged.
 */
export function recalculateGroupMembership(
  groups: MatcherGroup[],
  clients: MatcherClient[],
): MatcherGroup[] {
  return groups.map((group) => recalculateSingleGroupMembership(group, clients));
}

/**
 * Recalculate membership for a single group: whoever its rules match, and the
 * clients chosen by hand on top. A group without rules is returned as it is.
 */
export function recalculateSingleGroupMembership(
  group: MatcherGroup,
  clients: MatcherClient[],
): MatcherGroup {
  const { filterConfig } = group;
  if (!filterConfig || !hasRules(filterConfig)) return group;

  const matching = clients.filter((client) => clientMatchesFilters(client, filterConfig));
  const clientIds = [
    ...new Set([...matching.map((client) => client.id), ...(group.manualClientIds ?? [])]),
  ];

  return {
    ...group,
    clientIds,
    clientCount: clientIds.length + (group.externalContacts?.length ?? 0),
    updatedAt: new Date().toISOString(),
  };
}
