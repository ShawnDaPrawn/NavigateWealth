/**
 * Group Matcher - Evaluates client membership based on filter criteria
 *
 * §5.4 — Consistent filter evaluation for communication groups.
 *
 * Filter types match the GroupFilterConfig from communication-types.ts:
 * - Range filters (netWorth, age, income, dependants, retirementAge) use { min?, max? } objects
 * - String filters (gender, country, maritalStatus, employmentStatus, occupation) use string[]
 * - Product filters use { provider?, type? } objects matched against client product data
 */

import {
  hasDynamicFilters,
  normalizeGroupFilters,
} from '../../../shared/communication/groupRules.ts';
import type { GroupFilterConfig } from './communication-types.ts';

export interface MatcherClient {
  id: string;
  /** Display only (group preview); not used for matching. */
  firstName?: string;
  lastName?: string;
  email?: string;
  gender?: string;
  country?: string;
  income?: number;
  occupation?: string;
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

// Birth dates are civil dates. At midnight in South Africa it is still the
// previous day in UTC, and elapsed years depend on the number of leap days.
export function ageOnDate(birth: string | undefined, today: string): number | undefined {
  if (!birth) return undefined;
  // Preserve the given local day when a profile also stores a time/offset.
  const civil = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(birth)?.[1];
  const parsed = new Date(civil ?? birth);
  if (Number.isNaN(parsed.getTime())) return undefined;
  const date = parsed.toISOString().slice(0, 10);
  if ((civil && civil !== date) || date > today) return undefined;
  const years = Number(today.slice(0, 4)) - Number(date.slice(0, 4));
  return today.slice(5) < date.slice(5) ? years - 1 : years;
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
    // Persisted groups can still contain blank rows from older editors.
    if (range.min == null && range.max == null) return false;
    const min = range.min ?? -Infinity;
    const max = range.max ?? Infinity;
    return value >= min && value <= max;
  });
}

/**
 * Check if a client matches a group's filter configuration.
 * All active filter categories must pass (AND logic between categories).
 * Within a category, multiple values use OR logic.
 */
export function clientMatchesFilters(
  client: MatcherClient,
  filterConfig: GroupFilterConfig,
): boolean {
  if (!hasDynamicFilters(filterConfig)) {
    return false; // No active filters = manual group, don't auto-assign
  }

  // Gender filter (OR within, AND with other categories)
  if (filterConfig.genderFilters?.length) {
    if (!client.gender) return false;
    const matches = filterConfig.genderFilters.some(
      (f) => f.toLowerCase() === client.gender!.toLowerCase(),
    );
    if (!matches) return false;
  }

  // Country filter
  if (filterConfig.countryFilters?.length) {
    if (!client.country) return false;
    const matches = filterConfig.countryFilters.some(
      (f) => f.toLowerCase() === client.country!.toLowerCase(),
    );
    if (!matches) return false;
  }

  // Marital status filter
  if (filterConfig.maritalStatusFilters?.length) {
    if (!client.maritalStatus) return false;
    const matches = filterConfig.maritalStatusFilters.some(
      (f) => f.toLowerCase() === client.maritalStatus!.toLowerCase(),
    );
    if (!matches) return false;
  }

  // Employment status filter
  if (filterConfig.employmentStatusFilters?.length) {
    if (!client.employmentStatus) return false;
    const matches = filterConfig.employmentStatusFilters.some(
      (f) => f.toLowerCase() === client.employmentStatus!.toLowerCase(),
    );
    if (!matches) return false;
  }

  // Occupation filter
  if (filterConfig.occupationFilters?.length) {
    if (!client.occupation) return false;
    const matches = filterConfig.occupationFilters.some(
      (f) => f.toLowerCase() === client.occupation!.toLowerCase(),
    );
    if (!matches) return false;
  }

  // Net Worth filter (range objects)
  if (filterConfig.netWorthFilters?.length) {
    if (!matchesRangeFilter(client.netWorth, filterConfig.netWorthFilters)) {
      return false;
    }
  }

  // Age filter (range objects)
  if (filterConfig.ageFilters?.length) {
    if (!matchesRangeFilter(client.age, filterConfig.ageFilters)) {
      return false;
    }
  }

  // Income filter (range objects)
  if (filterConfig.incomeFilters?.length) {
    if (!matchesRangeFilter(client.income, filterConfig.incomeFilters)) {
      return false;
    }
  }

  // Dependant count filter (range objects)
  if (filterConfig.dependantCountFilters?.length) {
    if (!matchesRangeFilter(client.dependants, filterConfig.dependantCountFilters)) {
      return false;
    }
  }

  // Retirement age filter (range objects)
  if (filterConfig.retirementAgeFilters?.length) {
    if (!matchesRangeFilter(client.retirementAge, filterConfig.retirementAgeFilters)) {
      return false;
    }
  }

  // Product filter — matches against client.products array
  // OR logic: client must have at least one product matching ANY filter rule
  if (filterConfig.productFilters?.length) {
    if (!client.products || client.products.length === 0) return false;

    const matchesAnyProductRule = filterConfig.productFilters.some((rule) => {
      if (!rule.provider && !rule.type) return false;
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
 * Recalculate membership for a single group.
 */
export function recalculateSingleGroupMembership(
  group: MatcherGroup,
  clients: MatcherClient[],
): MatcherGroup {
  // Classify before cleaning: a legacy group with only blank rows must
  // recalculate to no rule matches, never keep the old wildcard audience.
  if (!group.filterConfig || !hasDynamicFilters(group.filterConfig)) return group;
  const rules = normalizeGroupFilters(group.filterConfig);

  // Only active clients may join either way, and an overlap counts once.
  const manual = new Set(group.manualClientIds);
  const matchingClientIds = clients
    .filter((client) => manual.has(client.id) || clientMatchesFilters(client, rules))
    .map((client) => client.id);

  return {
    ...group,
    clientIds: matchingClientIds,
    clientCount: matchingClientIds.length + (group.externalContacts?.length ?? 0),
    updatedAt: new Date().toISOString(),
  };
}
