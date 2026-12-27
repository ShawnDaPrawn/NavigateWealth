/**
 * Replace a screening list in small steps.
 *
 * A single edge request has about 2 seconds of CPU (and 256 MB). Parsing a
 * whole multi-megabyte file and writing every chunk in that one request is
 * what exhausted the worker on 2026-11-30 (`CPU Time exceeded`, HTTP 546)
 * for a 7 MB / 46,032-row CSV. Nothing was stored, because the worker was
 * killed before the list pointer moved.
 *
 * The browser reads the file with the shared parser and sends a few hundred
 * entries at a time. Those parts are stored under a version key the list does
 * not point at yet. Commit counts what changed, then moves the pointer. Until
 * that write, readers still see the previous version, so a failed or abandoned
 * upload cannot empty a list or leave it half-replaced.
 */

import {
  diffEntryKeys,
  entryKey,
  MAX_LIST_ENTRIES,
  LIST_UPLOAD_PART_ENTRIES,
  type ScreeningEntry,
} from '../../../shared/compliance/screening.ts';
import type { Actor } from './compliance-config-service.ts';
import { getList } from './compliance-screening-service.ts';
import { saToday } from '../../../shared/compliance/calendar.ts';
import { APIError, NotFoundError } from './error.middleware.ts';
import {
  listEntryChunks,
  listKeyChunks,
  listUploadOpen,
  listUploads,
  screeningLists,
  type ListUploadSession,
} from './repositories/compliance-repository.ts';

const BUCKETS = 8;
/** Both sides together at or under this are compared in one request. */
const ONE_SHOT_DIFF_ENTRIES = 2_000;
const INDEX_PER_CALL = 4;
const DELETE_BATCH = 40;
const DELETE_PER_CALL = 200;
const MAX_PARTS = 2_000;

const now = () => new Date().toISOString();

const NAME_MAX = 800;
const ALIAS_MAX = 500;
const ALIAS_COUNT = 40;
const DOB_MAX = 40;
const ID_MAX = 120;
const NATIONALITY_MAX = 400;
const REFERENCE_MAX = 160;
const DETAILS_MAX = 8_000;

export interface ListUploadProgress {
  pending: true;
  phase: 'preparing' | 'comparing' | 'finishing';
  done: number;
  total: number;
  /** True only on the request that moved the list pointer. The route audits that once. */
  justPublished: boolean;
  added: number;
  removed: number;
}

export interface ListUploadSummary {
  list: Awaited<ReturnType<typeof getList>>;
  format: ListUploadSession['format'];
  skipped: number;
  added: number;
  removed: number;
  justPublished: boolean;
}

function versionIds(listId: string, versionKey: string, count: number, from = 0): string[] {
  const ids: string[] = [];
  const end = Math.min(count, from + DELETE_BATCH);
  for (let i = from; i < end; i++) ids.push(`${listId}:${versionKey}:${i}`);
  return ids;
}

/** Delete up to {@link DELETE_PER_CALL} chunks. Returns how many are now gone. */
async function deleteChunks(
  listId: string,
  versionKey: string,
  count: number,
  from: number,
): Promise<number> {
  let cursor = from;
  const end = Math.min(count, from + DELETE_PER_CALL);
  while (cursor < end) {
    const ids = versionIds(listId, versionKey, end, cursor);
    if (!ids.length) break;
    await listEntryChunks.removeMany(ids);
    await listKeyChunks.removeMany(ids);
    cursor += ids.length;
  }
  return cursor;
}

async function deleteVersion(listId: string, versionKey: string, count: number): Promise<void> {
  let cursor = 0;
  // A 40 MB file is a few hundred chunks. Deleting them is I/O, not CPU.
  while (cursor < count && cursor < MAX_PARTS) {
    const next = await deleteChunks(listId, versionKey, count, cursor);
    if (next === cursor) break;
    cursor = next;
  }
}

function chunkId(session: ListUploadSession, index: number): string {
  return `${session.listId}:${session.versionKey}:${index}`;
}

async function loadSession(listId: string, uploadId: string): Promise<ListUploadSession> {
  const session = await listUploads.get(uploadId);
  if (!session || session.listId !== listId) throw new NotFoundError('Upload not found');
  return session;
}

const STALE = new APIError(
  'This upload was replaced by a newer one. Start it again.',
  409,
  'LIST_UPLOAD_STALE',
);

async function requireCurrent(listId: string, uploadId: string): Promise<ListUploadSession> {
  const session = await loadSession(listId, uploadId);
  if (session.published || session.status === 'committed' || session.status === 'committing') {
    return session;
  }
  const open = await listUploadOpen.get(listId);
  if (session.status !== 'open' || open !== uploadId) throw STALE;
  return session;
}

/**
 * Move an open upload to `next` only if the stored status is still `open`.
 * Returns false when a commit or a cancellation already won that transition,
 * so the caller must not delete chunks it no longer owns.
 */
function claimOpen(current: ListUploadSession, next: ListUploadSession): Promise<boolean> {
  return listUploads.putIf(current.id, next, 'status', 'open');
}

function textField(value: unknown, max: number, label: string): string {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') {
    throw new APIError(
      `A ${label} in this part is not text. Upload the file again.`,
      400,
      'LIST_UPLOAD_PART',
    );
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new APIError(
      `A ${label} in this part is too long. Shorten it and upload the file again.`,
      400,
      'LIST_UPLOAD_PART',
    );
  }
  return trimmed;
}

/** Keep only the fields the parser produces, with a hard cap so one part cannot blow the worker. */
export function sanitiseUploadedEntry(raw: unknown): ScreeningEntry {
  if (!raw || typeof raw !== 'object') {
    throw new APIError(
      'A row in this part could not be read. Upload the file again.',
      400,
      'LIST_UPLOAD_PART',
    );
  }
  const row = raw as Record<string, unknown>;
  const name = textField(row.name, NAME_MAX, 'name');
  if (!name) {
    throw new APIError(
      'A row in this part has no name. Upload the file again.',
      400,
      'LIST_UPLOAD_PART',
    );
  }
  const aliases = Array.isArray(row.aliases) ? row.aliases : [];
  if (aliases.length > ALIAS_COUNT) {
    throw new APIError(
      'A row in this part has too many aliases. Upload the file again.',
      400,
      'LIST_UPLOAD_PART',
    );
  }
  const aliasText = aliases.map((alias) => textField(alias, ALIAS_MAX, 'alias')).filter(Boolean);
  const dob = textField(row.dob, DOB_MAX, 'date of birth');
  const idNumber = textField(row.idNumber, ID_MAX, 'identity number');
  const nationality = textField(row.nationality, NATIONALITY_MAX, 'nationality');
  const reference = textField(row.reference, REFERENCE_MAX, 'reference');
  const details = textField(row.details, DETAILS_MAX, 'detail');
  const kind =
    row.kind == null || row.kind === ''
      ? undefined
      : row.kind === 'individual' || row.kind === 'entity'
        ? row.kind
        : null;
  if (kind === null) {
    throw new APIError(
      'A row in this part has a type this importer does not know. Upload the file again.',
      400,
      'LIST_UPLOAD_PART',
    );
  }
  return {
    name,
    ...(aliasText.length ? { aliases: aliasText } : {}),
    ...(dob ? { dob } : {}),
    ...(idNumber ? { idNumber } : {}),
    ...(nationality ? { nationality } : {}),
    ...(reference ? { reference } : {}),
    ...(details ? { details } : {}),
    ...(kind ? { kind } : {}),
  };
}

export async function beginListUpload(
  listId: string,
  input: { fileName?: string; versionDate?: string; format: ListUploadSession['format'] },
  actor: Actor,
): Promise<{ uploadId: string }> {
  const list = await getList(listId);
  if (list.editable) {
    throw new APIError('This list is edited entry by entry, not uploaded.', 400, 'LIST_EDITABLE');
  }
  const openId = await listUploadOpen.get(listId);
  if (openId) {
    const previous = await listUploads.get(openId);
    // Only a still-open upload can be cancelled. `putIf` is one statement, so a
    // commit that has already moved the session to `committing` keeps its
    // chunks and this start does not delete them out from under the pointer.
    if (
      previous &&
      !previous.published &&
      previous.status === 'open' &&
      previous.versionKey !== list.versionKey
    ) {
      const won = await claimOpen(previous, { ...previous, status: 'aborted' });
      if (won) await deleteVersion(previous.listId, previous.versionKey, previous.received.length);
    }
  }
  const versionDate = /^\d{4}-\d{2}-\d{2}$/.test(input.versionDate ?? '')
    ? input.versionDate!
    : saToday();
  const session: ListUploadSession = {
    id: crypto.randomUUID(),
    listId,
    versionKey: crypto.randomUUID().slice(0, 8),
    fileName: (input.fileName || 'list').trim().slice(0, 200) || 'list',
    versionDate,
    format: input.format,
    status: 'open',
    actorName: actor.name,
    createdAt: now(),
    received: [],
    sealed: false,
    expectedEntries: 0,
    skipped: 0,
    oldVersionKey: list.versionKey,
    oldChunks: list.chunks,
    oldEntries: list.entries,
    oldKeysReady: 0,
    nextBucket: 0,
    added: 0,
    removed: 0,
    published: false,
    cleaned: 0,
  };
  await listUploads.put(session.id, session);
  await listUploadOpen.put(listId, session.id);
  return { uploadId: session.id };
}

export async function putListUploadPart(
  listId: string,
  uploadId: string,
  index: number,
  rawEntries: unknown[],
): Promise<{ ok: true; entries: number }> {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_PARTS) {
    throw new APIError(
      'This part is out of range. Upload the file again.',
      400,
      'LIST_UPLOAD_PART',
    );
  }
  if (rawEntries.length < 1 || rawEntries.length > LIST_UPLOAD_PART_ENTRIES) {
    throw new APIError(
      'This part has the wrong number of rows. Upload the file again.',
      400,
      'LIST_UPLOAD_PART',
    );
  }
  const session = await requireCurrent(listId, uploadId);
  if (session.sealed || session.published) {
    throw new APIError(
      'This upload is already being saved. Start it again to send different rows.',
      409,
      'LIST_UPLOAD_SEALED',
    );
  }
  const entries = rawEntries.map(sanitiseUploadedEntry);
  const id = chunkId(session, index);
  await listEntryChunks.put(id, entries);
  await listKeyChunks.put(
    id,
    entries.map((entry) => entryKey(entry)),
  );
  const received = session.received.slice();
  while (received.length < index) received.push(null);
  received[index] = entries.length;
  session.received = received;
  await listUploads.put(session.id, session);
  return { ok: true, entries: entries.length };
}

async function markOldKeysReady(session: ListUploadSession): Promise<number> {
  if (session.oldKeysReady >= session.oldChunks) return session.oldChunks;
  if (session.oldChunks === 0) return 0;
  if (session.oldKeysReady === 0) {
    const first = await listKeyChunks.get(`${session.listId}:${session.oldVersionKey}:0`);
    // A published version writes every key chunk before the pointer moves,
    // so the first chunk standing in means the rest do too. A list loaded
    // before key chunks existed has none.
    if (first) return session.oldChunks;
  }
  const end = Math.min(session.oldChunks, session.oldKeysReady + INDEX_PER_CALL);
  for (let i = session.oldKeysReady; i < end; i++) {
    const id = `${session.listId}:${session.oldVersionKey}:${i}`;
    const existing = await listKeyChunks.get(id);
    if (!existing) {
      const entries = (await listEntryChunks.get(id)) ?? [];
      await listKeyChunks.put(
        id,
        entries.map((entry) => entryKey(entry)),
      );
    }
  }
  return end;
}

function keyBucket(key: string, buckets: number): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % buckets;
}

async function keysFor(
  listId: string,
  versionKey: string,
  chunks: number,
  bucket: number | null,
): Promise<string[]> {
  const out: string[] = [];
  for (let start = 0; start < chunks; start += DELETE_BATCH) {
    const ids: string[] = [];
    const end = Math.min(chunks, start + DELETE_BATCH);
    for (let i = start; i < end; i++) ids.push(`${listId}:${versionKey}:${i}`);
    const rows = await listKeyChunks.getMany(ids);
    for (let i = 0; i < rows.length; i++) {
      let keys = rows[i];
      if (!keys) {
        const entries = (await listEntryChunks.get(ids[i]!)) ?? [];
        keys = entries.map((entry) => entryKey(entry));
        await listKeyChunks.put(ids[i]!, keys);
      }
      for (const key of keys) {
        if (bucket === null || keyBucket(key, BUCKETS) === bucket) out.push(key);
      }
    }
  }
  return out;
}

function progress(
  phase: ListUploadProgress['phase'],
  done: number,
  total: number,
  justPublished = false,
  added = 0,
  removed = 0,
): ListUploadProgress {
  return { pending: true, phase, done, total, justPublished, added, removed };
}

async function compare(session: ListUploadSession): Promise<ListUploadProgress | null> {
  if (session.nextBucket >= BUCKETS) return null;
  if (session.oldChunks === 0) {
    session.added = session.expectedEntries;
    session.removed = 0;
    session.nextBucket = BUCKETS;
    await listUploads.put(session.id, session);
    return null;
  }
  const total = session.oldEntries + session.expectedEntries;
  if (total <= ONE_SHOT_DIFF_ENTRIES) {
    const diff = diffEntryKeys(
      await keysFor(session.listId, session.oldVersionKey, session.oldChunks, null),
      await keysFor(session.listId, session.versionKey, session.received.length, null),
    );
    session.added = diff.added;
    session.removed = diff.removed;
    session.nextBucket = BUCKETS;
    await listUploads.put(session.id, session);
    return null;
  }
  const bucket = session.nextBucket;
  const diff = diffEntryKeys(
    await keysFor(session.listId, session.oldVersionKey, session.oldChunks, bucket),
    await keysFor(session.listId, session.versionKey, session.received.length, bucket),
  );
  session.added += diff.added;
  session.removed += diff.removed;
  session.nextBucket = bucket + 1;
  await listUploads.put(session.id, session);
  if (session.nextBucket < BUCKETS) return progress('comparing', session.nextBucket, BUCKETS);
  return null;
}

async function publish(session: ListUploadSession): Promise<void> {
  const list = await getList(session.listId);
  if (list.versionKey !== session.versionKey) {
    const stored = await listUploads.get(session.id);
    if (!stored || stored.status === 'aborted' || stored.published) throw STALE;
    if (session.expectedEntries > 0) {
      const first = await listEntryChunks.get(`${session.listId}:${session.versionKey}:0`);
      if (!first?.length) throw STALE;
    }
    const at = now();
    await screeningLists.put(list.id, {
      ...list,
      versionDate: session.versionDate,
      entries: session.expectedEntries,
      chunks: session.received.length,
      versionKey: session.versionKey,
      updatedAt: at,
      history: [
        {
          versionDate: session.versionDate,
          entries: session.expectedEntries,
          added: session.added,
          removed: session.removed,
          fileName: session.fileName,
          uploadedBy: session.actorName,
          uploadedAt: at,
        },
        ...list.history,
      ].slice(0, 50),
    });
  }
  session.published = true;
  session.status = 'committed';
  await listUploads.put(session.id, session);
  if ((await listUploadOpen.get(session.listId)) === session.id) {
    await listUploadOpen.remove(session.listId);
  }
}

function summaryOf(
  session: ListUploadSession,
  list: Awaited<ReturnType<typeof getList>>,
  justPublished: boolean,
): ListUploadSummary {
  return {
    list,
    format: session.format,
    skipped: session.skipped,
    added: session.added,
    removed: session.removed,
    justPublished,
  };
}

export async function commitListUpload(
  listId: string,
  uploadId: string,
  claimed: { entries: number; skipped: number },
): Promise<ListUploadProgress | ListUploadSummary> {
  if (
    !Number.isInteger(claimed.entries) ||
    claimed.entries < 1 ||
    claimed.entries > MAX_LIST_ENTRIES ||
    !Number.isInteger(claimed.skipped) ||
    claimed.skipped < 0
  ) {
    throw new APIError('The upload could not be checked. Start it again.', 400, 'LIST_UPLOAD');
  }
  const session = await requireCurrent(listId, uploadId);
  if (!session.sealed) {
    const complete =
      session.received.length > 0 && session.received.every((count) => count != null);
    const got = session.received.reduce<number>((sum, count) => sum + (count ?? 0), 0);
    if (!complete || got !== claimed.entries) {
      throw new APIError(
        'The upload is incomplete, so the list was not changed. Start it again.',
        400,
        'LIST_UPLOAD_INCOMPLETE',
      );
    }
    const sealed: ListUploadSession = {
      ...session,
      sealed: true,
      expectedEntries: got,
      skipped: claimed.skipped,
      status: 'committing',
    };
    // One winner. A cancellation that already aborted this upload leaves the
    // chunks it deleted unreferenced, and this commit stops before the pointer moves.
    const won = await claimOpen(session, sealed);
    if (!won) throw STALE;
    Object.assign(session, sealed);
  }

  let justPublished = false;
  if (!session.published) {
    if (session.oldKeysReady < session.oldChunks) {
      session.oldKeysReady = await markOldKeysReady(session);
      await listUploads.put(session.id, session);
      if (session.oldKeysReady < session.oldChunks) {
        return progress('preparing', session.oldKeysReady, session.oldChunks);
      }
    }
    const pending = await compare(session);
    if (pending) return pending;
    await publish(session);
    justPublished = true;
  }

  if (session.cleaned < session.oldChunks && session.oldVersionKey !== session.versionKey) {
    session.cleaned = await deleteChunks(
      session.listId,
      session.oldVersionKey,
      session.oldChunks,
      session.cleaned,
    );
    await listUploads.put(session.id, session);
    if (session.cleaned < session.oldChunks) {
      return progress(
        'finishing',
        session.cleaned,
        session.oldChunks,
        justPublished,
        session.added,
        session.removed,
      );
    }
  }

  return summaryOf(session, await getList(listId), justPublished);
}

export async function abortListUpload(listId: string, uploadId: string): Promise<void> {
  const session = await listUploads.get(uploadId);
  if (!session || session.listId !== listId || session.published || session.status !== 'open') {
    return;
  }
  const list = await getList(listId).catch(() => null);
  if (list && session.versionKey === list.versionKey) return;
  const won = await claimOpen(session, { ...session, status: 'aborted' });
  // Lost the race to a commit that is already publishing this version.
  if (!won) return;
  await deleteVersion(session.listId, session.versionKey, session.received.length);
  if ((await listUploadOpen.get(listId)) === uploadId) await listUploadOpen.remove(listId);
}
