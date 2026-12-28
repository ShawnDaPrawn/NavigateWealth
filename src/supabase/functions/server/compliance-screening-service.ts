/**
 * Screening lists and screening itself.
 *
 * The firm uploads each list (the FIC's targeted financial sanctions list, PEP
 * lists, anything else it chooses to use). A new upload replaces the list's
 * entries, keeps a line in its history, and reports what changed so everyone
 * can be screened against the additions (FICA s26A: "without delay").
 *
 * Nothing here decides a match. It finds names that are close enough to need a
 * person's decision, and records which version of each list was used.
 */

import {
  diffEntries,
  entryKey,
  parseListFile,
  screenSubject,
  type ListType,
  type ScreeningEntry,
  type ScreeningSubject,
} from '../../../shared/compliance/screening.ts';
import type { ScreenedParty } from '../../../shared/compliance/entities.ts';
import type { ListResult, ScreeningHit } from '../../../shared/compliance/riskReport.ts';
import { saToday } from '../../../shared/compliance/calendar.ts';
import { APIError, NotFoundError } from './error.middleware.ts';
import { getConfigState, getMeta, type Actor } from './compliance-config-service.ts';
import {
  complianceSetup,
  listEntryChunks,
  listKeyChunks,
  screeningAlerts,
  screeningLists,
  type ScreeningAlert,
  type StoredList,
} from './repositories/compliance-repository.ts';

const CHUNK_SIZE = 1000;
/** `getMany` puts every key in the request URL, so chunks are read in batches. */
const CHUNK_READ_BATCH = 50;
/** How many chunks one `putMany` sends. Each chunk is a JSON value of its own. */
const CHUNK_WRITE_BATCH = 10;
export const MAX_LIST_FILE_BYTES = 40 * 1024 * 1024;
/**
 * Largest file the single-request upload will parse.
 *
 * On 2026-11-30 a 7 MB / 46,032-row CSV posted to `/lists/:id/upload` was
 * stopped with `CPU Time exceeded`: an edge worker has 2 seconds of CPU, and
 * that request spent it parsing the whole file and writing every chunk.
 * Larger files go through the part upload, which keeps each request small.
 */
export const ONE_SHOT_MAX_BYTES = 1_500_000;

/** The list moved on while it was being read or saved: doing it again puts it right. */
const LIST_CHANGED = 'LIST_CHANGED';

const now = () => new Date().toISOString();

const STARTING_LISTS: Array<
  Pick<StoredList, 'id' | 'name' | 'publisher' | 'type' | 'required' | 'editable'>
> = [
  {
    id: 'fic-tfs',
    name: 'FIC targeted financial sanctions list',
    publisher: 'UN Security Council designations, published by the FIC',
    type: 'sanctions',
    required: true,
    editable: false,
  },
  {
    id: 'pep-domestic',
    name: 'Domestic politically exposed persons',
    publisher: 'A list you buy or compile. FICA Schedule 3A defines the positions, not the names',
    type: 'pep',
    required: false,
    editable: false,
  },
  {
    id: 'pep-foreign',
    name: 'Foreign politically exposed persons',
    publisher: 'A list you buy or compile. FICA Schedule 3B defines the positions, not the names',
    type: 'pep',
    required: false,
    editable: false,
  },
  {
    id: 'pip',
    name: 'Prominent influential persons',
    publisher: 'A list you buy or compile. FICA Schedule 3C defines the positions, not the names',
    type: 'pep',
    required: false,
    editable: false,
  },
  {
    id: 'watchlist',
    name: 'Navigate Wealth watchlist',
    publisher: 'People we declined, exited or reported',
    type: 'internal',
    required: false,
    editable: true,
  },
];

function blankList(seed: (typeof STARTING_LISTS)[number]): StoredList {
  const at = now();
  return {
    ...seed,
    versionDate: '',
    entries: 0,
    chunks: 0,
    versionKey: 'empty',
    history: [],
    createdAt: at,
    updatedAt: at,
  };
}

/** Every list, creating the ones FICA requires the first time they are asked for. */
export async function getLists(): Promise<StoredList[]> {
  const [meta, done] = await Promise.all([getMeta(), complianceSetup.get('lists')]);
  if (!meta.listsSeeded && !done) {
    // Only create what is missing: a list that already has an upload is never
    // replaced by a blank one, even if two first requests arrive together.
    const ids = STARTING_LISTS.map((s) => s.id);
    const existing = await screeningLists.getMany(ids);
    await screeningLists.putMany(
      STARTING_LISTS.filter((_, i) => !existing[i]).map((s) => [s.id, blankList(s)] as const),
    );
    await complianceSetup.put('lists', { doneAt: new Date().toISOString() });
  }
  const stored = await screeningLists.listAll('compliance screening lists: a handful of rows');
  // Only the targeted financial sanctions list is required by law. Lists of
  // politically exposed people were seeded as required before that was fixed.
  const seeds = new Map(STARTING_LISTS.map((s) => [s.id, s]));
  const lists = stored.map((l) => {
    const seed = seeds.get(l.id);
    return seed ? { ...l, required: seed.required, publisher: seed.publisher } : l;
  });
  const order = STARTING_LISTS.map((s) => s.id);
  return lists.sort((a, b) => {
    const [ia, ib] = [order.indexOf(a.id), order.indexOf(b.id)];
    if (a.editable !== b.editable) return a.editable ? 1 : -1;
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.name.localeCompare(b.name);
  });
}

export async function getList(id: string): Promise<StoredList> {
  const list = (await getLists()).find((l) => l.id === id);
  if (!list) throw new NotFoundError('Screening list not found');
  return list;
}

/**
 * Every entry of a list. A missing chunk is refused rather than skipped: a name
 * checked against half a list would read as clear, and a change saved from half
 * a list would lose the rest. It happens when the list is replaced while it is
 * being read, and reading it again puts it right. Only an upload, which replaces
 * the whole list, may read past a gap (`allowGaps`).
 */
export async function readEntries(list: StoredList, allowGaps = false): Promise<ScreeningEntry[]> {
  const ids = Array.from({ length: list.chunks }, (_, i) => `${list.id}:${list.versionKey}:${i}`);
  const entries: ScreeningEntry[] = [];
  for (let start = 0; start < ids.length; start += CHUNK_READ_BATCH) {
    const chunks = await listEntryChunks.getMany(ids.slice(start, start + CHUNK_READ_BATCH));
    for (const chunk of chunks) {
      if (chunk) entries.push(...chunk);
      else if (!allowGaps) {
        throw new APIError(
          `“${list.name}” could not be read in full, so nothing was checked against it or changed. Try again. If this keeps happening, load the list again.`,
          409,
          LIST_CHANGED,
        );
      }
    }
  }
  return entries;
}

async function writeEntries(
  list: StoredList,
  entries: ScreeningEntry[],
  change: { versionDate: string; fileName: string; added: number; removed: number },
  actor: Actor,
): Promise<StoredList> {
  const previous = { chunks: list.chunks, versionKey: list.versionKey };
  const versionKey = crypto.randomUUID().slice(0, 8);
  const chunks = Math.ceil(entries.length / CHUNK_SIZE);
  for (let start = 0; start < chunks; start += CHUNK_WRITE_BATCH) {
    const end = Math.min(chunks, start + CHUNK_WRITE_BATCH);
    const entryRows: Array<readonly [string, ScreeningEntry[]]> = [];
    const keyRows: Array<readonly [string, string[]]> = [];
    for (let i = start; i < end; i++) {
      const slice = entries.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const id = `${list.id}:${versionKey}:${i}`;
      entryRows.push([id, slice]);
      keyRows.push([id, slice.map(entryKey)]);
    }
    await listEntryChunks.putMany(entryRows);
    await listKeyChunks.putMany(keyRows);
  }
  const at = now();
  const next: StoredList = {
    ...list,
    versionDate: change.versionDate,
    entries: entries.length,
    chunks,
    versionKey,
    updatedAt: at,
    history: [
      {
        versionDate: change.versionDate,
        entries: entries.length,
        added: change.added,
        removed: change.removed,
        fileName: change.fileName,
        uploadedBy: actor.name,
        uploadedAt: at,
      },
      ...list.history,
    ].slice(0, 50),
  };
  // The new chunks are in place before the pointer moves. It moves only from the
  // version this change was worked out from, so nobody else's change is lost.
  if (!(await screeningLists.putIf(list.id, next, 'versionKey', previous.versionKey))) {
    await removeVersionChunks(list.id, versionKey, chunks);
    throw new APIError(
      'Someone else changed this list at the same moment. Try again.',
      409,
      LIST_CHANGED,
    );
  }
  await removeVersionChunks(list.id, previous.versionKey, previous.chunks);
  return next;
}

/** `mdel` puts every key in the request URL, so a long list is deleted in batches. */
async function removeVersionChunks(
  listId: string,
  versionKey: string,
  chunks: number,
): Promise<void> {
  for (let start = 0; start < chunks; start += CHUNK_READ_BATCH) {
    const ids: string[] = [];
    const end = Math.min(chunks, start + CHUNK_READ_BATCH);
    for (let i = start; i < end; i++) ids.push(`${listId}:${versionKey}:${i}`);
    await listEntryChunks.removeMany(ids);
    await listKeyChunks.removeMany(ids);
  }
}

export interface UploadResult {
  list: StoredList;
  format: string;
  skipped: number;
  added: number;
  removed: number;
  /** New entries, for screening everyone against the additions straight away. */
  addedEntries: ScreeningEntry[];
}

export async function replaceListFromFile(
  listId: string,
  file: { text: string; name: string },
  versionDate: string,
  actor: Actor,
): Promise<UploadResult> {
  const list = await getList(listId);
  if (list.editable) {
    throw new APIError('This list is edited entry by entry, not uploaded.', 400, 'LIST_EDITABLE');
  }
  let parsed;
  try {
    parsed = parseListFile(file.text, file.name);
  } catch (err) {
    throw new APIError(
      err instanceof Error ? err.message : 'The file could not be read.',
      400,
      'LIST_FILE',
    );
  }
  const before = await readEntries(list, true);
  const { added, removed } = diffEntries(before, parsed.entries);
  const next = await writeEntries(
    list,
    parsed.entries,
    {
      versionDate: versionDate || saToday(),
      fileName: file.name,
      added: added.length,
      removed,
    },
    actor,
  );
  return {
    list: next,
    format: parsed.format,
    skipped: parsed.skipped,
    added: added.length,
    removed,
    addedEntries: added.slice(0, 5000),
  };
}

export async function createList(
  input: { name: string; publisher: string; type: ListType },
  actor: Actor,
): Promise<StoredList> {
  const id = `list-${crypto.randomUUID().slice(0, 8)}`;
  const list = blankList({ id, ...input, required: false, editable: false });
  await screeningLists.put(id, list);
  void actor;
  return list;
}

export async function removeList(id: string): Promise<StoredList> {
  const list = await getList(id);
  if (list.required) {
    throw new APIError(
      'This list is required by FICA and cannot be removed.',
      400,
      'LIST_REQUIRED',
    );
  }
  await removeVersionChunks(list.id, list.versionKey, list.chunks);
  await screeningLists.remove(id);
  return list;
}

/**
 * Change an editable list (the watchlist) entry by entry. When someone else
 * saves first, their version is read and the change is made to that.
 */
async function editEntries(
  listId: string,
  change: (entries: ScreeningEntry[]) => ScreeningEntry[],
  counts: { added: number; removed: number },
  actor: Actor,
): Promise<StoredList> {
  for (let attempt = 1; ; attempt += 1) {
    const list = await getList(listId);
    if (!list.editable) {
      throw new APIError(
        'Entries on this list come from its uploaded file.',
        400,
        'LIST_NOT_EDITABLE',
      );
    }
    try {
      const entries = change(await readEntries(list));
      return await writeEntries(
        list,
        entries,
        { versionDate: saToday(), fileName: '', ...counts },
        actor,
      );
    } catch (error) {
      if (attempt >= 5 || !(error instanceof APIError) || error.code !== LIST_CHANGED) throw error;
    }
  }
}

/** Add one entry to an editable list (the watchlist). */
export function addListEntry(
  listId: string,
  entry: ScreeningEntry,
  actor: Actor,
): Promise<StoredList> {
  const added = { ...entry, reference: entry.reference || crypto.randomUUID().slice(0, 8) };
  return editEntries(listId, (entries) => [added, ...entries], { added: 1, removed: 0 }, actor);
}

export function removeListEntry(
  listId: string,
  reference: string,
  actor: Actor,
): Promise<StoredList> {
  const without = (entries: ScreeningEntry[]) => {
    const kept = entries.filter((e) => e.reference !== reference);
    if (kept.length === entries.length) throw new NotFoundError('Entry not found');
    return kept;
  };
  return editEntries(listId, without, { added: 0, removed: 1 }, actor);
}

export async function searchEntries(
  listId: string,
  query: string,
  limit: number,
): Promise<{ entries: ScreeningEntry[]; total: number }> {
  const list = await getList(listId);
  const entries = await readEntries(list);
  const q = query.trim().toLowerCase();
  const found = q
    ? entries.filter((e) =>
        [e.name, ...(e.aliases ?? []), e.reference ?? '', e.details ?? '']
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
    : entries;
  return { entries: found.slice(0, limit), total: found.length };
}

// ============================================================================
// Screening
// ============================================================================

export interface ScreeningOutcome {
  lists: ListResult[];
  hits: ScreeningHit[];
  /** Lists that have never been loaded, so the result is not complete. */
  emptyLists: string[];
}

/** Screen one subject against every list. */
export function screen(subject: ScreeningSubject): Promise<ScreeningOutcome> {
  return screenParties([subject]);
}

/**
 * Screen several parties against every list in one pass, reading each list
 * once. Used for a company or trust report, where the entity and every person
 * behind it are screened together and each hit says whom it concerns.
 */
export async function screenParties(
  subjects: Array<ScreeningSubject & { party?: ScreenedParty }>,
): Promise<ScreeningOutcome> {
  const { live, draft } = await getConfigState();
  const settings = (live ?? draft)!.settings;
  const lists = await getLists();
  const results: ListResult[] = [];
  const hits: ScreeningHit[] = [];
  const emptyLists: string[] = [];
  for (const list of lists) {
    if (!list.entries) {
      // Every list a file is meant to be loaded into, required by law or not:
      // the person screening needs to know what was not checked.
      if (!list.editable) emptyLists.push(list.name);
      results.push({
        listId: list.id,
        name: list.name,
        type: list.type,
        versionDate: '',
        entries: 0,
        hits: 0,
      });
      continue;
    }
    const entries = await readEntries(list);
    let found = 0;
    for (const { party, ...subject } of subjects) {
      const matches = screenSubject(subject, entries, {
        threshold: settings.matchThreshold,
        useDateOfBirth: settings.useDateOfBirth,
      });
      found += matches.length;
      for (const m of matches) {
        hits.push({
          id: crypto.randomUUID(),
          listId: list.id,
          listType: list.type,
          entryName: m.entry.name,
          matchedName: m.matchedName,
          score: m.score,
          dob: m.entry.dob ?? '',
          reference: m.entry.reference ?? '',
          details: [m.entry.details, m.entry.nationality].filter(Boolean).join(' · '),
          notes: m.notes,
          decision: 'open',
          reason: '',
          decidedBy: '',
          decidedAt: '',
          ...(party ? { concerns: party } : {}),
        });
      }
    }
    results.push({
      listId: list.id,
      name: list.name,
      type: list.type,
      versionDate: list.versionDate,
      entries: list.entries,
      hits: found,
    });
  }
  return { lists: results, hits, emptyLists };
}

/**
 * Screen a batch of people against one list and raise an alert for each new
 * possible match. Used after a list is replaced; the caller pages through
 * everyone so no single request does unbounded work.
 */
export async function screenBatch(
  listId: string,
  subjects: Array<ScreeningSubject & { id: string; label?: string }>,
): Promise<{ screened: number; alerts: ScreeningAlert[] }> {
  const { live, draft } = await getConfigState();
  const settings = (live ?? draft)!.settings;
  const list = await getList(listId);
  const entries = await readEntries(list);
  const existing = await screeningAlerts.listAll(
    'open screening alerts, to avoid raising one twice',
  );
  // One alert per person and list entry. The entry is told apart by its
  // reference or date of birth as well as its name, so clearing one namesake
  // never hides a different person of the same name who is listed later.
  const keyOf = (subjectId: string, entryKey: string) => `${subjectId}|${list.id}|${entryKey}`;
  const entryKeyOf = (e: ScreeningEntry) => [e.name, e.reference ?? '', e.dob ?? ''].join('#');
  // Only this list's alerts count: a match cleared on another list must never
  // hide the same person turning up on this one.
  const seen = new Set(
    existing
      .filter((a) => a.listId === list.id)
      .map((a) => keyOf(a.subjectId, a.entryKey || a.entryName)),
  );
  const alerts: ScreeningAlert[] = [];
  for (const subject of subjects) {
    const raised = (e: ScreeningEntry) =>
      seen.has(keyOf(subject.id, entryKeyOf(e))) ||
      (seen.has(keyOf(subject.id, e.name)) && !e.reference && !e.dob);
    const matches = screenSubject(subject, entries, {
      threshold: settings.matchThreshold,
      useDateOfBirth: settings.useDateOfBirth,
      limit: 3,
      // Three namesakes ruled out before must not take the place of a new entry.
      skip: raised,
    });
    for (const m of matches) {
      if (raised(m.entry)) continue;
      const entryKey = entryKeyOf(m.entry);
      seen.add(keyOf(subject.id, entryKey));
      const at = now();
      alerts.push({
        id: crypto.randomUUID(),
        subjectId: subject.id,
        // A person behind a company or trust is named with the entity they belong to.
        subjectName: subject.label?.trim() || subject.name,
        listId: list.id,
        listName: list.name,
        listType: list.type,
        entryName: m.entry.name,
        entryKey,
        score: m.score,
        details: [m.entry.details, m.entry.dob, ...m.notes].filter(Boolean).join(' · '),
        status: 'open',
        reason: '',
        decidedBy: '',
        createdAt: at,
        updatedAt: at,
      });
    }
  }
  if (alerts.length) await screeningAlerts.putMany(alerts.map((a) => [a.id, a] as const));
  return { screened: subjects.length, alerts };
}

export async function getAlerts(): Promise<ScreeningAlert[]> {
  const alerts = await screeningAlerts.listAll('compliance screening alerts');
  return alerts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function decideAlert(
  id: string,
  decision: 'cleared' | 'confirmed',
  reason: string,
  actor: Actor,
): Promise<ScreeningAlert> {
  const alert = await screeningAlerts.get(id);
  if (!alert) throw new NotFoundError('Alert not found');
  const next: ScreeningAlert = {
    ...alert,
    status: decision,
    reason,
    decidedBy: actor.name,
    updatedAt: now(),
  };
  await screeningAlerts.put(id, next);
  return next;
}
