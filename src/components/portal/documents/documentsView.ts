/**
 * What the client's Documents page shows, worked out from the document list:
 * the categories to filter by, the packs that group several files, and the
 * rows the Document History page's filters (search, category, date range)
 * leave.
 *
 * The shared endpoint returns the newest document first; nothing here mutates
 * the query's array.
 */
import { format } from 'date-fns';
import type { DocumentItem } from '../usePortalDocuments';

export interface DocumentPack {
  id: string;
  title: string;
  documents: DocumentItem[];
  category: string;
  date: string;
}

export type DocumentRow = DocumentItem | DocumentPack;

export const kindOf = (doc: DocumentItem) => doc.productCategory?.trim() || 'General';

export const isPack = (row: DocumentRow): row is DocumentPack => 'documents' in row;

/** Each pack sits at its most recent upload, its files in title order. */
export function groupDocuments(documents: readonly DocumentItem[]): DocumentRow[] {
  const packs = new Map<string, DocumentItem[]>();
  for (const doc of documents) {
    if (!doc.packId) continue;
    const pack = packs.get(doc.packId);
    if (pack) pack.push(doc);
    else packs.set(doc.packId, [doc]);
  }
  const rows: DocumentRow[] = [];
  for (const doc of documents) {
    const pack = doc.packId && packs.get(doc.packId);
    if (!pack || pack.length < 2) {
      rows.push(doc);
    } else if (pack[0] === doc && doc.packId) {
      rows.push({
        id: doc.packId,
        title: doc.packTitle || doc.title.replace(/\s\(\d+\)$/, ''),
        documents: [...pack].sort((a, b) =>
          a.title.localeCompare(b.title, undefined, { numeric: true }),
        ),
        category: doc.productCategory,
        date: doc.uploadDate,
      });
    }
  }
  return rows;
}

/** The categories to filter by, A to Z, as the Document History page lists them. */
export function documentCategories(documents: readonly DocumentItem[]): string[] {
  return Array.from(new Set(documents.map(kindOf))).sort((a, b) => a.localeCompare(b));
}

/** The date ranges the Document History page offers, newest first. */
export const DATE_RANGES = [
  { value: 'all', label: 'All Time', days: 0 },
  { value: 'week', label: 'Last 7 Days', days: 7 },
  { value: 'month', label: 'Last 30 Days', days: 30 },
  { value: '3months', label: 'Last 3 Months', days: 90 },
  { value: 'year', label: 'Last Year', days: 365 },
] as const;

export type DateRange = (typeof DATE_RANGES)[number]['value'];

export interface DocumentFilters {
  search: string;
  /** A category name, or null for all of them. */
  category: string | null;
  range: DateRange;
}

export const NO_FILTERS: DocumentFilters = { search: '', category: null, range: 'all' };

/**
 * The same three filters as the Document History page: a search over the
 * title, file name, link, description, pack and policy number; a category;
 * and how recent. Without one the list keeps its packs; with one, the
 * matching files show directly, even from inside a pack.
 */
export function visibleDocuments(
  documents: readonly DocumentItem[],
  { search, category, range }: DocumentFilters,
  now: Date = new Date(),
): { rows: DocumentRow[]; filtering: boolean } {
  const term = search.trim().toLowerCase();
  const days = DATE_RANGES.find((r) => r.value === range)?.days ?? 0;
  if (!term && category === null && !days) {
    return { rows: groupDocuments(documents), filtering: false };
  }
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
  const rows = documents.filter(
    (doc) =>
      (category === null || kindOf(doc) === category) &&
      (!days || new Date(doc.uploadDate).getTime() >= cutoff) &&
      (!term ||
        [doc.title, doc.fileName, doc.url, doc.description, doc.packTitle, doc.policyNumber].some(
          (value) => value?.toLowerCase().includes(term),
        )),
  );
  return { rows, filtering: true };
}

export function formatDocumentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return format(date, 'd MMM yyyy');
}

export function formatFileSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
