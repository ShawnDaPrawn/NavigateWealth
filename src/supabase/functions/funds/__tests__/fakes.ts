/**
 * An in-memory `FundStore` that keeps the table's rules the routes rely on:
 * two funds in use may not share a name key or an ISIN. With it, the drafts and platforms.
 */
import { fundNameKey, type Fund, type FundInput } from '../../../../shared/funds/fund';
import { isNewer, type FundDraft } from '../../../../shared/funds/draft';
import type { PlatformLink } from '../../../../shared/funds/platforms';
import type { PlatformStore } from '../platform-store';
import type { DraftStore, NewDraft } from '../draft-store';
import { DuplicateFundError, DuplicateIsinError, searchTerm, type FundStore } from '../fund-store';

interface FakeRow extends Fund {
  nameKey: string;
  createdBy: string;
  updatedBy: string;
  sheetSeen?: string | null;
  sheetHash?: string | null;
  newerSheetUrl?: string | null;
  linkCheckedAt?: string | null;
  linkCheck?: string | null;
}

const toFund = ({
  nameKey: _k,
  createdBy: _c,
  updatedBy: _u,
  sheetSeen: _s,
  sheetHash: _h,
  newerSheetUrl: _n,
  linkCheckedAt: _a,
  linkCheck: _l,
  ...fund
}: FakeRow): Fund => fund;

export function createFakeFundStore() {
  const rows: FakeRow[] = [];
  /** What `policyCounts` answers; tests set it. */
  const counts: Record<string, number> = {};
  let next = 1;
  /** Update times one millisecond apart, so two writes never share one. */
  let tick = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 1) + tick++).toISOString();

  /** The table's two uniqueness rules, among funds not archived: name key and ISIN. */
  const refuseClash = (input: FundInput, exceptId?: string) => {
    const others = rows.filter((r) => !r.archived && r.id !== exceptId);
    if (others.some((r) => r.nameKey === fundNameKey(input.name))) throw new DuplicateFundError();
    if (input.isin && others.some((r) => r.isin === input.isin)) throw new DuplicateIsinError();
  };

  const store: FundStore = {
    async list({ q, limit, offset = 0, includeArchived }) {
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
        funds: matches.slice(offset, offset + limit).map(toFund),
        truncated: matches.length > offset + limit,
      };
    },
    async byIds(ids) {
      return rows.filter((r) => ids.includes(r.id)).map(toFund);
    },
    async create(input, userId) {
      refuseClash(input);
      const id = `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`;
      const row: FakeRow = {
        id,
        ...input,
        archived: false,
        onWebsite: false,
        updatedAt: stamp(),
        factSheetCheck: null,
        nameKey: fundNameKey(input.name),
        createdBy: userId,
        updatedBy: userId ?? '',
      };
      rows.push(row);
      return toFund(row);
    },
    async update(id, input, archived, userId) {
      const row = rows.find((r) => r.id === id);
      if (!row) return null;
      if (!archived) refuseClash(input, id);
      Object.assign(row, input, {
        archived,
        sheetHash: null,
        ...(archived ? { onWebsite: false } : {}),
        nameKey: fundNameKey(input.name),
        updatedBy: userId ?? '',
        updatedAt: stamp(),
      });
      return toFund(row);
    },
    async dueForCheck({ sheetBefore, checkedBefore, limit }) {
      return rows
        .filter((r) => !r.archived && (r.factSheetUrl || r.newerSheetUrl))
        .filter((r) => !r.factSheetDate || r.factSheetDate < sheetBefore)
        .filter((r) => !r.sheetSeen || r.sheetSeen < sheetBefore)
        .filter((r) => !r.factSheetCheck || r.factSheetCheck.at < checkedBefore)
        .filter(
          (r) => r.factSheetCheck?.result !== 'link_only' || r.factSheetCheck.at < sheetBefore,
        )
        .sort((a, b) => (a.factSheetCheck?.at ?? '').localeCompare(b.factSheetCheck?.at ?? ''))
        .slice(0, limit)
        .map((r) => ({
          ...toFund(r),
          sheetHash: r.sheetHash ?? null,
          newerSheetUrl: r.newerSheetUrl ?? null,
        }));
    },
    async dueLinks({ checkedBefore, limit }) {
      return rows
        .filter((r) => !r.archived && r.factSheetUrl)
        .filter((r) => !r.linkCheckedAt || r.linkCheckedAt < checkedBefore)
        .sort((a, b) => (a.linkCheckedAt ?? '').localeCompare(b.linkCheckedAt ?? ''))
        .slice(0, limit)
        .map((r) => ({ id: r.id, url: r.factSheetUrl!, hasFigures: r.factSheetDate !== null }));
    },
    async recordLink({ id, url, hasFigures }, { at, result, movedTo }) {
      const row = rows.find((r) => r.id === id && r.factSheetUrl === url);
      if (!row) return;
      Object.assign(row, {
        linkCheckedAt: at,
        linkCheck: result,
        ...(movedTo && hasFigures ? { newerSheetUrl: movedTo } : {}),
      });
      if (!movedTo || hasFigures) return;
      Object.assign(row, {
        factSheetUrl: movedTo,
        newerSheetUrl: null,
        factSheetCheck: null,
        sheetSeen: null,
        sheetHash: null,
        updatedAt: stamp(),
      });
    },
    async recordCheck(id, check, file) {
      const row = rows.find((r) => r.id === id);
      if (row) row.factSheetCheck = { ...check };
      if (row && file && row.updatedAt === file.fundUpdatedAt) row.sheetHash = file.hash;
    },
    async onWebsite() {
      return rows
        .filter((r) => r.onWebsite && !r.archived)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(toFund);
    },
    async setOnWebsite(ids, on, userId) {
      const changed = rows.filter((r) => ids.includes(r.id) && r.onWebsite !== on && !r.archived);
      for (const row of changed) {
        Object.assign(row, { onWebsite: on, updatedBy: userId, updatedAt: stamp() });
      }
      return changed.length;
    },
    async policyCounts() {
      return { ...counts };
    },
  };

  /** Every draft put up, with how it was decided. */
  const proposed: Array<NewDraft & { id: string; state: string; decidedBy?: string }> = [];
  const drafts: DraftStore = {
    async propose(draft) {
      const waiting = proposed.find((p) => p.fundId === draft.fundId && p.state === 'open');
      if (waiting && waiting.input.factSheetDate! > draft.input.factSheetDate!) return false;
      for (const p of proposed) {
        if (p.fundId === draft.fundId && p.state === 'open') p.state = 'replaced';
      }
      const id = `00000000-0000-4000-9000-${String(proposed.length + 1).padStart(12, '0')}`;
      proposed.push({ ...draft, id, state: 'open' });
      const row = rows.find((r) => r.id === draft.fundId);
      if (row) row.sheetSeen = draft.input.factSheetDate;
      return true;
    },
    async open(ids) {
      return proposed
        .filter((p) => p.state === 'open' && (!ids || ids.includes(p.id)))
        .map((p): FundDraft => ({
          id: p.id,
          fund: toFund(rows.find((r) => r.id === p.fundId)!),
          input: p.input,
          problems: p.problems,
          source: p.source,
          linkWas: p.linkWas,
          createdAt: '2026-12-16T01:47:00Z',
        }))
        .filter((d) => !d.fund.archived && isNewer(d.fund, d.input));
    },
    async approve(draft, input, userId) {
      const open = proposed.find((p) => p.id === draft.id && p.state === 'open');
      if (!open) return 'gone';
      const row = rows.find((r) => r.id === draft.fund.id);
      if (!row || row.archived || row.updatedAt !== draft.fund.updatedAt) return 'changed';
      refuseClash(input, row.id);
      Object.assign(row, input, {
        nameKey: fundNameKey(input.name),
        updatedBy: userId,
        updatedAt: stamp(),
      });
      Object.assign(open, { state: 'approved', decidedBy: userId });
      return 'approved';
    },
    async dismiss(id, userId) {
      const open = proposed.find((p) => p.id === id && p.state === 'open');
      if (open) Object.assign(open, { state: 'dismissed', decidedBy: userId });
      return !!open;
    },
  };

  /** The platforms table. */
  const links: PlatformLink[] = [];
  const platforms: PlatformStore = {
    async all() {
      return links.map((link) => ({ ...link }));
    },
    async save(platform, saved, on) {
      for (const link of saved) {
        const at = links.findIndex((l) => l.platform === platform && l.isin === link.isin);
        links.splice(at < 0 ? links.length : at, at < 0 ? 0 : 1, { ...link, platform, seenOn: on });
      }
    },
    async remove(platform, isins) {
      const gone = links.filter((l) => l.platform === platform && isins.includes(l.isin));
      for (const link of gone) links.splice(links.indexOf(link), 1);
      return gone.map((link) => link.fundId);
    },
  };

  return { store, rows, counts, drafts, proposed, platforms, links };
}
