import { describe, expect, it } from 'vitest';
import type { DocumentItem } from '../../usePortalDocuments';
import {
  NO_FILTERS,
  documentCategories,
  formatDocumentDate,
  formatFileSize,
  groupDocuments,
  isPack,
  visibleDocuments,
} from '../documentsView';

const doc = (over: Partial<DocumentItem> & { id: string }): DocumentItem => ({
  type: 'document',
  title: over.id,
  uploadDate: '2026-12-01',
  productCategory: 'Life',
  ...over,
});

it('lists each category once, A to Z, with uncategorised documents under General', () => {
  const docs = [
    doc({ id: 'a', productCategory: 'Tax' }),
    doc({ id: 'b', productCategory: ' ' }),
    doc({ id: 'c', productCategory: 'Tax' }),
    doc({ id: 'd', productCategory: 'Advice' }),
  ];
  expect(documentCategories(docs)).toEqual(['Advice', 'General', 'Tax']);
});

describe('visibleDocuments', () => {
  const docs = [
    doc({ id: 'p1', title: 'Benefits', packId: 'p', packTitle: 'Review' }),
    doc({ id: 'p2', title: 'Fees', packId: 'p', packTitle: 'Review', isFavourite: true }),
    doc({ id: 's', title: 'Schedule', productCategory: 'Investment', policyNumber: 'AG-778' }),
  ];

  it('keeps packs when nothing is filtered', () => {
    const { rows, filtering } = visibleDocuments(docs, { ...NO_FILTERS, search: '  ' });
    expect(filtering).toBe(false);
    expect(rows.map((r) => (isPack(r) ? `pack:${r.title}` : r.id))).toEqual(['pack:Review', 's']);
  });

  it('shows the files in a category directly, even from inside a pack', () => {
    const { rows } = visibleDocuments(docs, { ...NO_FILTERS, category: 'Life' });
    expect(rows.map((r) => r.id)).toEqual(['p1', 'p2']);
  });

  it('keeps only documents from inside the date range, as Document History does', () => {
    const now = new Date('2026-12-17T12:00:00Z');
    const dated = [
      doc({ id: 'new', uploadDate: '2026-12-12' }),
      doc({ id: 'autumn', uploadDate: '2026-10-01' }),
      doc({ id: 'old', uploadDate: '2025-06-01' }),
    ];
    const ids = (range: 'week' | 'month' | '3months' | 'year') =>
      visibleDocuments(dated, { ...NO_FILTERS, range }, now).rows.map((r) => r.id);
    expect(ids('week')).toEqual(['new']);
    expect(ids('month')).toEqual(['new']);
    expect(ids('3months')).toEqual(['new', 'autumn']);
    expect(ids('year')).toEqual(['new', 'autumn']);
  });

  it('finds a document by its policy number', () => {
    const { rows } = visibleDocuments(docs, { ...NO_FILTERS, search: 'ag-77' });
    expect(rows.map((r) => r.id)).toEqual(['s']);
  });
});

it('groups a pack at its newest file and sorts its files by title', () => {
  const rows = groupDocuments([
    doc({ id: '2', title: 'Part 10', packId: 'x', packTitle: 'Pack' }),
    doc({ id: 'solo' }),
    doc({ id: '1', title: 'Part 9', packId: 'x', packTitle: 'Pack' }),
  ]);
  expect(rows).toHaveLength(2);
  const pack = rows[0];
  expect(isPack(pack) && pack.documents.map((d) => d.title)).toEqual(['Part 9', 'Part 10']);
});

it('formats dates and sizes without inventing values', () => {
  expect(formatDocumentDate('2026-09-08')).toBe('8 Sep 2026');
  expect(formatDocumentDate('not a date')).toBe('');
  expect(formatFileSize(undefined)).toBe('');
  expect(formatFileSize(300)).toBe('1 KB');
  expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
});
