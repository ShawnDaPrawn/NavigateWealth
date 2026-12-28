/**
 * The client profile's sections, grouped the way a person thinks about them
 * (design: `Profile`), and the short hint beside each one.
 *
 * A hint states only what the profile already records: how many people or
 * accounts, the risk profile's result. Nothing is scored or estimated here.
 */
import type { KnownBudgetExpense } from '@/shared/budget/knownBudgetExpenses';
import { deriveLiabilityBudgetExpenses } from '@/shared/budget/knownBudgetExpenses';
import { budgetSplit, type OwnBudgetLine } from '@/shared/budget/budgetSplit';
import { hasNoMainFields, type EntryList } from '@/shared/client-profile/profileEntries';

export type ProfileSectionId =
  | 'personal'
  | 'contact'
  | 'identity'
  | 'address'
  | 'employment'
  | 'health'
  | 'family'
  | 'banking'
  | 'assets'
  | 'budgeting'
  | 'risk'
  | 'planning'
  | 'compliance';

export interface ProfileSectionItem {
  id: ProfileSectionId;
  label: string;
}

export interface ProfileLinkItem {
  href: string;
  label: string;
}

export interface ProfileGroup {
  label: string;
  items: Array<ProfileSectionItem | ProfileLinkItem>;
}

export const PROFILE_GROUPS: ProfileGroup[] = [
  {
    label: 'About you',
    items: [
      { id: 'personal', label: 'Personal details' },
      { id: 'contact', label: 'Contact details' },
      { id: 'identity', label: 'Identity' },
      { id: 'address', label: 'Address' },
      { id: 'employment', label: 'Employment' },
      { id: 'health', label: 'Health' },
    ],
  },
  { label: 'Your people', items: [{ id: 'family', label: 'Family' }] },
  {
    label: 'Your money',
    items: [
      { id: 'banking', label: 'Bank accounts' },
      { id: 'assets', label: 'What you own and owe' },
      { id: 'budgeting', label: 'Budget' },
    ],
  },
  {
    label: 'Planning',
    items: [
      { id: 'risk', label: 'Risk profile' },
      { id: 'planning', label: 'Planning' },
    ],
  },
  {
    label: 'Account',
    items: [
      { href: '/security', label: 'Sign-in and security' },
      { id: 'compliance', label: 'Compliance and consent' },
    ],
  },
];

const SECTION_IDS = new Set<string>(
  PROFILE_GROUPS.flatMap((g) => g.items.flatMap((i) => ('id' in i ? [i.id] : []))),
);

/** The section a `?tab=` link names, or null when it names none we show. */
export function profileSectionFromTab(tab: string | null): ProfileSectionId | null {
  return tab && SECTION_IDS.has(tab) ? (tab as ProfileSectionId) : null;
}

export function profileSectionLabel(id: ProfileSectionId): string {
  for (const group of PROFILE_GROUPS) {
    for (const item of group.items) if ('id' in item && item.id === id) return item.label;
  }
  return id;
}

export interface ProfileHintData {
  familyMembers?: unknown;
  bankAccounts?: unknown;
  riskAssessment?: { riskCategory?: unknown } | null;
  netIncome?: unknown;
  budgetExpenses?: unknown;
  liabilities?: unknown;
}

/** Entries that say something: a form that "Add" has just opened is nobody yet. */
const count = (list: EntryList, value: unknown) =>
  Array.isArray(value) ? value.filter((entry) => !hasNoMainFields(list, entry)).length : 0;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What the profile records for a section, in a few words, or null. */
export function profileSectionHint(
  id: ProfileSectionId,
  data: ProfileHintData,
  policyExpenses: KnownBudgetExpense[] = [],
): string | null {
  switch (id) {
    case 'family': {
      const n = count('familyMembers', data.familyMembers);
      return n ? plural(n, 'person', 'people') : null;
    }
    case 'banking': {
      const n = count('bankAccounts', data.bankAccounts);
      return n ? plural(n, 'account', 'accounts') : null;
    }
    case 'risk': {
      const category = data.riskAssessment?.riskCategory;
      return typeof category === 'string' && category.trim() ? category.trim() : null;
    }
    case 'budgeting': {
      const own = Array.isArray(data.budgetExpenses)
        ? (data.budgetExpenses as OwnBudgetLine[])
        : [];
      const known = [...deriveLiabilityBudgetExpenses(data.liabilities), ...policyExpenses];
      const needs = budgetSplit(data.netIncome, own, known).groups.find((g) => g.key === 'needs');
      return needs && needs.share !== null && needs.total > 0 ? `Needs ${needs.share}%` : null;
    }
    default:
      return null;
  }
}
