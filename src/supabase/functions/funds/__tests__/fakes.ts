/**
 * An in-memory `FundStore` that keeps the table's one rule the routes rely
 * on: two funds in use may not share a name key.
 */
import { fundNameKey, type Fund, type FundInput } from '../../../../shared/funds/fund';
import { DuplicateFundError, searchTerm, type FundStore } from '../fund-store';

interface FakeRow extends Fund {
  nameKey: string;
  createdBy: string;
  updatedBy: string;
}

export function createFakeFundStore() {
  const rows: FakeRow[] = [];
  /** What `policyCounts` answers; tests set it. */
  const counts: Record<string, number> = {};
  let next = 1;
  /** Update times one millisecond apart, so two writes never share one. */
  let tick = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 1) + tick++).toISOString();

  const clash = (input: FundInput, exceptId?: string) =>
    rows.some((r) => !r.archived && r.id !== exceptId && r.nameKey === fundNameKey(input.name));

  const store: FundStore = {
    async list({ q, limit, includeArchived }) {
      const term = searchTerm(q);
      const words = term ? term.split(' ') : [];
      const matches = rows
        .filter((r) => includeArchived || !r.archived)
        .filter((r) => {
          if (words.length === 0) return true;
          const hay = [r.nameKey, r.manager ?? '', r.asisaCategory ?? ''].map((v) =>
            v.toLowerCase(),
          );
          return hay.some((h) => words.every((w) => h.includes(w)));
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return {
        funds: matches
          .slice(0, limit)
          .map(({ nameKey: _k, createdBy: _c, updatedBy: _u, ...f }) => f),
        truncated: matches.length > limit,
      };
    },
    async byIds(ids) {
      return rows
        .filter((r) => ids.includes(r.id))
        .map(({ nameKey: _k, createdBy: _c, updatedBy: _u, ...f }) => f);
    },
    async create(input, userId) {
      if (clash(input)) throw new DuplicateFundError();
      const id = `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`;
      const row: FakeRow = {
        id,
        ...input,
        archived: false,
        updatedAt: stamp(),
        factSheetCheck: null,
        nameKey: fundNameKey(input.name),
        createdBy: userId,
        updatedBy: userId ?? '',
      };
      rows.push(row);
      const { nameKey: _k, createdBy: _c, updatedBy: _u, ...fund } = row;
      return fund;
    },
    async update(id, input, archived, userId) {
      const row = rows.find((r) => r.id === id);
      if (!row) return null;
      if (!archived && clash(input, id)) throw new DuplicateFundError();
      Object.assign(row, input, {
        archived,
        nameKey: fundNameKey(input.name),
        updatedBy: userId ?? '',
        updatedAt: stamp(),
      });
      const { nameKey: _k, createdBy: _c, updatedBy: _u, ...fund } = row;
      return fund;
    },
    async saveReading(id, input, seenUpdatedAt) {
      const row = rows.find((r) => r.id === id);
      if (!row || row.archived || row.updatedAt !== seenUpdatedAt) return null;
      if (clash(input, id)) throw new DuplicateFundError();
      Object.assign(row, input, {
        nameKey: fundNameKey(input.name),
        updatedBy: '',
        updatedAt: stamp(),
      });
      const { nameKey: _k, createdBy: _c, updatedBy: _u, ...fund } = row;
      return fund;
    },
    async dueForCheck({ sheetBefore, checkedBefore, limit }) {
      return rows
        .filter((r) => !r.archived && r.factSheetUrl)
        .filter((r) => !r.factSheetDate || r.factSheetDate < sheetBefore)
        .filter((r) => !r.factSheetCheck || r.factSheetCheck.at < checkedBefore)
        .sort((a, b) => (a.factSheetCheck?.at ?? '').localeCompare(b.factSheetCheck?.at ?? ''))
        .slice(0, limit)
        .map(({ nameKey: _k, createdBy: _c, updatedBy: _u, ...f }) => f);
    },
    async recordCheck(id, check) {
      const row = rows.find((r) => r.id === id);
      if (row) row.factSheetCheck = { ...check };
    },
    async policyCounts() {
      return { ...counts };
    },
  };

  return { store, rows, counts };
}
