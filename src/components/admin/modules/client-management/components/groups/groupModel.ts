import { groupKind, hasDynamicFilters } from '../../../../../../shared/communication/groupRules';
import type { ClientGroup, GroupFilterConfig } from '../../../communication';

export { groupKind, hasDynamicFilters };

export const NEWSLETTER_GROUP_ID = 'sys_newsletter_contacts';

export const GROUP_TYPE_FILTERS = ['all', 'with-filters', 'manual-only'] as const;
export type GroupTypeFilter = (typeof GROUP_TYPE_FILTERS)[number];
export const GROUP_TYPE_LABELS: Record<GroupTypeFilter, string> = {
  all: 'All',
  'with-filters': 'Dynamic filters',
  'manual-only': 'Manual',
};

export const GROUP_SORTS = ['updated', 'name', 'members'] as const;
export type GroupSort = (typeof GROUP_SORTS)[number];
export const GROUP_SORT_LABELS: Record<GroupSort, string> = {
  updated: 'Recently updated',
  name: 'Name',
  members: 'Members',
};

export const GROUP_EDITOR_VIEWS = ['filters', 'manual', 'contacts'] as const;
export type GroupEditorView = (typeof GROUP_EDITOR_VIEWS)[number];

/** The labels of the rules a group uses, for the list's summary line. */
export function activeFilterLabels(config?: GroupFilterConfig): string[] {
  if (!config) return [];
  const labels: string[] = [];
  if (config.productFilters?.length) labels.push('Products');
  if (config.netWorthFilters?.length) labels.push('Net worth');
  if (config.ageFilters?.length) labels.push('Age');
  if (config.maritalStatusFilters?.length) labels.push('Marital status');
  if (config.employmentStatusFilters?.length) labels.push('Employment');
  if (config.genderFilters?.length) labels.push('Gender');
  if (config.countryFilters?.length) labels.push('Country');
  if (config.incomeFilters?.length) labels.push('Income');
  if (config.occupationFilters?.length) labels.push('Occupation');
  if (config.dependantCountFilters?.length) labels.push('Dependants');
  if (config.retirementAgeFilters?.length) labels.push('Retirement age');
  return labels;
}

export const GROUP_KIND_LABELS = {
  auto: 'Automatic',
  system: 'System',
  dynamic: 'Dynamic filters',
  manual: 'Manual',
} as const;

/** Same rules as the old manager's type filter and sort. */
export function filterAndSortGroups(
  groups: ClientGroup[],
  { search, type, sort }: { search: string; type: GroupTypeFilter; sort: GroupSort },
): ClientGroup[] {
  let result = [...groups];
  if (search) {
    const lower = search.toLowerCase();
    result = result.filter(
      (g) => g.name.toLowerCase().includes(lower) || g.description?.toLowerCase().includes(lower),
    );
  }
  if (type === 'with-filters') {
    result = result.filter((g) => hasDynamicFilters(g.filterConfig));
  } else if (type === 'manual-only') {
    result = result.filter((g) => groupKind(g) === 'manual');
  }
  result.sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'members') return (b.clientCount || 0) - (a.clientCount || 0);
    const aDate = new Date(a.updatedAt || a.createdAt || 0).getTime();
    const bDate = new Date(b.updatedAt || b.createdAt || 0).getTime();
    return bDate - aDate;
  });
  return result;
}

export function formatGroupDate(value?: Date | string): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

/** Wait this long after the last rule change before asking for a new count. */
export const GROUP_PREVIEW_DEBOUNCE_MS = 400;

/** "12 clients match the rules" / "1 client matches the rules". */
export function matchCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'client matches' : 'clients match'} the rules`;
}
