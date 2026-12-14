/**
 * A will store and a file store held in memory, for tests. The will store
 * keeps the rules the table keeps: a row is written once it is no longer
 * `drafting`, issued once, and a verification code names one will.
 */
import {
  WILL_BUILDER_OFF,
  type WillBuilderSetting,
  type WillBuilderSettingStore,
} from '../setting';
import type { SavedAnswers, SavedAnswersStore } from '../saved-answers';
import { DraftInProgressError, UnknownOwnerError, type StoredWill, type WillStore } from '../store';
import type { WillFiles } from '../will-files';

export interface MemorySetting extends WillBuilderSettingStore {
  current: WillBuilderSetting;
}

/** The client setting, held in memory. Off unless a test says otherwise. */
export function memorySetting(enabled = false): MemorySetting {
  const setting: MemorySetting = {
    current: { ...WILL_BUILDER_OFF, enabled },
    async read() {
      return setting.current;
    },
    async write(next, by, at) {
      setting.current = { enabled: next, updatedAt: at, updatedBy: by };
      return setting.current;
    },
  };
  return setting;
}

export interface MemorySavedAnswers extends SavedAnswersStore {
  rows: Map<string, SavedAnswers>;
}

/** Unfinished answers, held in memory. */
export function memorySavedAnswers(now: () => number = () => Date.now()): MemorySavedAnswers {
  const rows = new Map<string, SavedAnswers>();
  return {
    rows,
    async get(userId) {
      return rows.get(userId) ?? null;
    },
    async save(userId, answers) {
      const kept = { answers, updatedAt: new Date(now()).toISOString() };
      rows.set(userId, kept);
      return kept;
    },
    async clear(userId) {
      rows.delete(userId);
    },
  };
}

export interface MemoryStore extends WillStore {
  rows: Map<string, StoredWill>;
  /** User ids that have no account. */
  unknownUsers: Set<string>;
}

export function memoryStore(now: () => number = () => Date.now()): MemoryStore {
  const rows = new Map<string, StoredWill>();
  const unknownUsers = new Set<string>();
  let made = 0;
  return {
    rows,
    unknownUsers,
    async create(will) {
      if (unknownUsers.has(will.userId)) throw new UnknownOwnerError();
      for (const other of rows.values()) {
        if (other.userId === will.userId && other.status === 'drafting') {
          throw new DraftInProgressError();
        }
      }
      made += 1;
      const at = new Date(now()).toISOString();
      const row: StoredWill = {
        ...will,
        id: `00000000-0000-4000-8000-${String(made).padStart(12, '0')}`,
        status: 'drafting',
        will: null,
        findings: null,
        failure: null,
        createdAt: at,
        updatedAt: at,
        draftedAt: null,
        issue: null,
      };
      rows.set(row.id, row);
      return { ...row };
    },
    async get(id) {
      const row = rows.get(id);
      return row ? { ...row } : null;
    },
    async listFor(userId, limit) {
      return [...rows.values()]
        .filter((row) => row.userId === userId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
        .slice(0, limit)
        .map((row) => ({ ...row }));
    },
    async listHeld(limit) {
      return [...rows.values()]
        .filter((row) => row.status === 'held_for_review')
        .sort(
          (a, b) =>
            (a.draftedAt ?? '').localeCompare(b.draftedAt ?? '') || a.id.localeCompare(b.id),
        )
        .slice(0, limit)
        .map((row) => ({ ...row }));
    },
    async draftingFor(userId) {
      for (const row of rows.values()) {
        if (row.userId === userId && row.status === 'drafting') return { ...row };
      }
      return null;
    },
    async finish(id, result) {
      const row = rows.get(id);
      if (!row || row.status !== 'drafting') return false;
      const at = new Date(now()).toISOString();
      rows.set(id, {
        ...row,
        status: result.status,
        will: 'will' in result ? result.will : null,
        findings: 'findings' in result ? result.findings : null,
        failure: 'failure' in result ? result.failure : null,
        updatedAt: at,
        draftedAt: at,
      });
      return true;
    },
    async issue(id, from, record) {
      const row = rows.get(id);
      if (!row || row.status !== from) return 'not_issuable';
      for (const other of rows.values()) {
        if (other.issue?.code === record.code) return 'code_taken';
      }
      const at = new Date(now()).toISOString();
      rows.set(id, { ...row, status: 'issued', updatedAt: at, issue: { ...record, issuedAt: at } });
      return 'issued';
    },
    async findIssued(by) {
      for (const row of rows.values()) {
        if (!row.issue) continue;
        if ('code' in by ? row.issue.code === by.code : row.issue.sha256 === by.sha256) {
          return { ...row };
        }
      }
      return null;
    },
  };
}

export interface MemoryFiles extends WillFiles {
  stored: Map<string, Uint8Array>;
}

export function memoryFiles(): MemoryFiles {
  const stored = new Map<string, Uint8Array>();
  return {
    stored,
    async put(path, bytes) {
      if (stored.has(path)) throw new Error(`A file is already at ${path}`);
      stored.set(path, bytes.slice());
    },
    async get(path) {
      const bytes = stored.get(path);
      if (!bytes) throw new Error(`No file at ${path}`);
      return bytes.slice();
    },
    async remove(path) {
      stored.delete(path);
    },
  };
}
