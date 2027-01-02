/** The tables behind Records of Advice, in memory, for the tests of the routes. */
import { vi } from 'vitest';
import type { ContractStore, StoredContract } from '../contract-store.ts';
import { RecordChangedError, type RecordStore, type StoredRecord } from '../record-store.ts';
import type { SourceFile, SourceFileStore } from '../source-files.ts';

export const NOW = new Date('2027-01-04T08:00:00Z');

/** The table, as its own tests (`quality/advice-records.test.mjs`) say it behaves. */
export function memoryStore() {
  const rows = new Map<string, StoredRecord>();
  let last = 0;
  const change = (id: string, revision: number, over: Partial<StoredRecord>) => {
    const row = rows.get(id);
    if (!row || row.revision !== revision || row.status === 'final') throw new RecordChangedError();
    const next = { ...row, ...over, revision: revision + 1 };
    rows.set(id, next);
    return next;
  };
  const store: RecordStore = {
    page: vi.fn(async () => ({ items: [...rows.values()], more: false })),
    get: async (id) => structuredClone(rows.get(id) ?? null),
    versions: async (number) =>
      [...rows.values()]
        .filter((row) => row.number === number)
        .sort((a, b) => b.version - a.version)
        .map(({ id, version, status, finalisedAt }) => ({ id, version, status, finalisedAt })),
    create: async (content, by, after) => {
      last += 1;
      const row: StoredRecord = {
        id: `00000000-0000-4000-8000-${String(last).padStart(12, '0')}`,
        number: after?.number ?? last,
        version: after?.version ?? 1,
        previousId: after?.id ?? null,
        status: 'draft',
        clientId: content.people[0].clientId,
        secondClientId: content.people[1]?.clientId ?? null,
        clientNames: content.people.map(({ name }) => name),
        adviserId: content.adviser.userId,
        adviserName: content.adviser.name,
        topics: content.topics.map(({ contract }) => contract.title),
        content,
        revision: 0,
        createdAt: NOW.toISOString(),
        createdBy: by,
        updatedAt: NOW.toISOString(),
        finalisedAt: null,
        pdfPath: null,
        filedAt: null,
        envelopeId: null,
        places: [],
      };
      rows.set(row.id, structuredClone(row));
      return row;
    },
    save: async (id, revision, content) => change(id, revision, { content }),
    finish: async (id, revision, { content, pdf, at }) =>
      change(id, revision, {
        ...{ content, status: 'final', finalisedAt: at, pdfPath: pdf.path, places: pdf.places },
      }),
    filed: async (id, at) => void rows.set(id, { ...rows.get(id)!, filedAt: at }),
    sentIn: async (id, envelopeId, before) => {
      const row = rows.get(id)!;
      if (row.envelopeId !== before) return false;
      rows.set(id, { ...row, envelopeId });
      return true;
    },
    envelopesOf: async (ids) =>
      new Map(
        ids.flatMap((id) => {
          const envelopeId = rows.get(id)?.envelopeId;
          return envelopeId ? [[id, envelopeId] as const] : [];
        }),
      ),
    remove: async (id) => rows.get(id)?.status === 'draft' && rows.delete(id),
  };
  return { store, rows };
}

/** The table `advice_contracts`. */
export function memoryContracts() {
  const rows: StoredContract[] = [];
  const contracts: ContractStore = {
    newest: async () => {
      const newest = new Map<string, StoredContract>();
      for (const row of rows) newest.set(row.id, row);
      return structuredClone([...newest.values()]);
    },
    add: async (row) => {
      if (rows.some(({ id, version }) => id === row.id && version === row.version))
        throw new RecordChangedError();
      rows.push(structuredClone(row));
    },
  };
  return contracts;
}

/** The table `advice_record_files`. */
export function memorySources() {
  const kept: Array<SourceFile & { text: string }> = [];
  const sources: SourceFileStore = {
    list: async (ids) => kept.filter(({ recordId }) => ids.includes(recordId)),
    texts: async (ids) => kept.filter(({ recordId, text }) => text && ids.includes(recordId)),
    add: async ({ by: _by, ...file }) => {
      const row = {
        ...{ ...file, id: `file-${kept.length + 1}`, createdAt: NOW.toISOString() },
        read: file.text.length > 0,
      };
      kept.push(row);
      return row;
    },
    remove: async (id) =>
      void kept.splice(
        kept.findIndex((one) => one.id === id),
        1,
      ),
  };
  return { sources, kept };
}
