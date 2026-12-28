/** What a client group's rules mean. The editors and the server read them the same way. */

interface Range {
  min?: number;
  max?: number;
}

export interface GroupFilterConfig {
  productFilters?: { provider?: string; type?: string }[];
  netWorthFilters?: Range[];
  ageFilters?: Range[];
  maritalStatusFilters?: string[];
  employmentStatusFilters?: string[];
  genderFilters?: string[];
  countryFilters?: string[];
  incomeFilters?: Range[];
  occupationFilters?: string[];
  dependantCountFilters?: Range[];
  retirementAgeFilters?: Range[];
  hasAssetsFilter?: boolean;
  hasLiabilitiesFilter?: boolean;
}

/** The rules the matcher knows. Anything else in a stored group decides nothing. */
const RULES = [
  'productFilters',
  'netWorthFilters',
  'ageFilters',
  'maritalStatusFilters',
  'employmentStatusFilters',
  'genderFilters',
  'countryFilters',
  'incomeFilters',
  'occupationFilters',
  'dependantCountFilters',
  'retirementAgeFilters',
] as const;

/** A row that was added and left blank. It asks for nothing, so everybody would meet it. */
const isBlank = (row: string | object) =>
  typeof row !== 'string' &&
  Object.values(row).every((v) => v === undefined || v === null || v === '');

/** The rules that say something. */
export function filledRules(config: GroupFilterConfig | null | undefined): GroupFilterConfig {
  const filled = RULES.map((name) => {
    const rows: (string | object)[] = config?.[name] ?? [];
    return [name, rows.filter((row) => !isBlank(row))] as const;
  });
  return Object.fromEntries(filled.filter(([, rows]) => rows.length > 0));
}

/** Whether clients join this group by themselves. */
export function hasRules(config: GroupFilterConfig | null | undefined): boolean {
  return Object.keys(filledRules(config)).length > 0;
}

interface GroupMembers {
  clientIds?: string[];
  manualClientIds?: string[];
  filterConfig?: GroupFilterConfig;
}

/**
 * The clients an admin chose for a group. When the group has rules as well, its
 * `clientIds` also hold everyone the rules match, so the choice is kept apart.
 */
export function handPickedClientIds(group: GroupMembers | null | undefined): string[] {
  return (hasRules(group?.filterConfig) ? group?.manualClientIds : group?.clientIds) ?? [];
}
