/** Pure helpers for showing and filtering register entries. */
import {
  BAD_STATUSES,
  entryYear,
  GIFT_LIMIT_RAND,
  OPEN_STATUSES,
  parseRand,
  REGISTERS,
  type RegisterColumn,
  type RegisterDefinition,
  type RegisterEntry,
} from '../../../../../shared/compliance';
import type { DsTone } from '../../../layout/page';
import { formatDate } from '../format';

export const REGISTER_GROUPS: ReadonlyArray<RegisterDefinition['group']> = [
  'Advice',
  'Conduct',
  'People',
  'Money laundering control',
  'Privacy',
  'Practice',
];

/** How a status word is coloured: amber while open, red when it went wrong. */
export function statusTone(value: string): DsTone {
  if (!value) return 'neutral';
  if (BAD_STATUSES.includes(value) || value === 'Filed late') return 'bad';
  if (OPEN_STATUSES.includes(value)) return 'warn';
  return 'ok';
}

/** "R 1 250.50": rand with spaces between thousands, cents only when there are some. */
export function formatRand(value: string | number | undefined): string {
  const amount = typeof value === 'number' ? value : parseRand(value);
  if (typeof value !== 'number' && !String(value ?? '').trim()) return '';
  const [whole, cents] = amount.toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `R ${grouped}${cents === '00' ? '' : '.' + cents}`;
}

/** A cell as plain text, for the table, search and phone cards. */
export function cellText(column: RegisterColumn, value: string | undefined): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (column.type === 'date') return formatDate(raw);
  if (column.type === 'money') return formatRand(raw);
  return raw;
}

export function matchesSearch(
  definition: RegisterDefinition,
  entry: RegisterEntry,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return definition.columns
    .map((c) => `${entry.values[c.key] ?? ''} ${cellText(c, entry.values[c.key])}`)
    .join(' ')
    .toLowerCase()
    .includes(q);
}

/** The years a register has entries for, newest first. */
export function entryYears(
  definition: RegisterDefinition,
  entries: readonly RegisterEntry[],
): number[] {
  return [...new Set(entries.map((e) => entryYear(definition, e)))].sort((a, b) => b - a);
}

export interface EntryFilter {
  query: string;
  /** 'all' or a four-digit year. */
  year: string;
  /** 'all' or a status word. */
  status: string;
}

export function filterEntries(
  definition: RegisterDefinition,
  entries: readonly RegisterEntry[],
  filter: EntryFilter,
): RegisterEntry[] {
  return entries.filter(
    (e) =>
      (filter.year === 'all' || String(entryYear(definition, e)) === filter.year) &&
      (filter.status === 'all' || (e.values.status ?? '') === filter.status) &&
      matchesSearch(definition, e, filter.query),
  );
}

export function statusColumn(definition: RegisterDefinition): RegisterColumn | undefined {
  return definition.columns.find((c) => c.type === 'status');
}

/** "R 1 200 of R 1 000": a gift entry's running total against the yearly limit. */
export function giftTotalText(total: number): string {
  return `${formatRand(total)} of ${formatRand(GIFT_LIMIT_RAND)}`;
}

export function overGiftLimit(total: number | undefined): boolean {
  return (total ?? 0) > GIFT_LIMIT_RAND;
}

/** Registers matching a search over name, law and guidance, grouped in the fixed order. */
export function searchRegisters(
  query: string,
): Array<{ group: RegisterDefinition['group']; registers: RegisterDefinition[] }> {
  const q = query.trim().toLowerCase();
  return REGISTER_GROUPS.map((group) => ({
    group,
    registers: REGISTERS.filter(
      (r) =>
        r.group === group &&
        (!q || [r.name, r.basis, r.guidance, r.group].join(' ').toLowerCase().includes(q)),
    ),
  })).filter((g) => g.registers.length > 0);
}

/** Column keys that usually hold a client's name, and those that hold a staff member's. */
const CLIENT_KEYS = ['client', 'from', 'whose'];
const STAFF_KEYS = [
  'adviser',
  'person',
  'representative',
  'owner',
  'approvedBy',
  'authorisedBy',
  'name',
];

export function suggestionKind(column: RegisterColumn): 'client' | 'staff' | null {
  if (column.type !== 'text') return null;
  if (CLIENT_KEYS.includes(column.key)) return 'client';
  if (STAFF_KEYS.includes(column.key)) return 'staff';
  return null;
}
