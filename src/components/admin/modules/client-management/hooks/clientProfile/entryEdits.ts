/**
 * What "Cancel" goes back to.
 *
 * An edit to an entry (a bank account, an employer, ...) goes straight into the
 * profile on screen. Until 2026-12 Cancel only closed the entry, so what the
 * adviser had cancelled stayed there and the next "Save" of any entry stored
 * it. An entry whose main fields had been cleared was even taken off the list.
 *
 * A copy is made just before the first change, not when Edit is pressed: the
 * record can be loaded again behind an entry that is open but unchanged, and an
 * older copy would then undo what the client had changed meanwhile.
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { ProfileData } from '../../types';

export type EntryList =
  | 'assets'
  | 'bankAccounts'
  | 'chronicConditions'
  | 'employers'
  | 'familyMembers'
  | 'identityDocuments'
  | 'liabilities';

type Entry<L extends EntryList> = ProfileData[L][number];
type ReadPart = (profile: ProfileData) => unknown;

const SELF_EMPLOYMENT = [
  'selfEmployedCompanyName',
  'selfEmployedIndustry',
  'selfEmployedDescription',
] as const;

const readSelfEmployment: ReadPart = (profile) =>
  Object.fromEntries(SELF_EMPLOYMENT.map((field) => [field, profile[field]]));

/** `entries` with one entry as it was `before`, or without it when that is blank. */
export function asBefore<T extends { id: string }>(
  entries: T[],
  id: string,
  before: T | undefined,
  isBlank: (entry: T) => boolean,
): T[] {
  return entries.flatMap((entry) => {
    if (entry.id !== id) return [entry];
    const kept = before ?? entry;
    return isBlank(kept) ? [] : [kept];
  });
}

export function createEntryEdits(
  onScreen: MutableRefObject<ProfileData>,
  setProfileData: Dispatch<SetStateAction<ProfileData>>,
) {
  const copies = new Map<
    string,
    { read: ReadPart; before: unknown; withAdd?: Partial<ProfileData> }
  >();

  const keepPart = (key: string, read: ReadPart) => {
    if (!copies.has(key)) copies.set(key, { read, before: read(onScreen.current) });
  };
  const take = (key: string) => {
    const copy = copies.get(key);
    copies.delete(key);
    return copy;
  };
  const entryOf =
    (list: EntryList, id: string): ReadPart =>
    (profile) =>
      (profile[list] as Array<{ id: string }>).find((entry) => entry.id === id);

  /** The entry is about to change. */
  const keep = (list: EntryList, id: string) => keepPart(`${list}:${id}`, entryOf(list, id));

  /**
   * The entry was only just added: there is nothing to go back to. One that was
   * partly filled in stays after Cancel, so that it can be corrected. `withAdd`
   * is what else adding it changed, as it was: a blank one takes that along.
   */
  const added = (list: EntryList, id: string, withAdd?: Partial<ProfileData>) => {
    copies.set(`${list}:${id}`, { read: entryOf(list, id), before: undefined, withAdd });
  };

  /** Edit was pressed, or the entry was saved or removed. */
  const forget = (list: EntryList, id: string) => {
    copies.delete(`${list}:${id}`);
  };

  /** The entry as it was before the edit, once; undefined when it did not change. */
  const takeEntry = <L extends EntryList>(list: L, id: string) =>
    take(`${list}:${id}`)?.before as Entry<L> | undefined;

  /** Cancel: put the entry back, or take it off the list when it was blank. */
  const cancel = <L extends EntryList>(
    list: L,
    id: string,
    isBlank: (entry: Entry<L>) => boolean,
  ) => {
    const copy = take(`${list}:${id}`);
    setProfileData((prev) => {
      const entries = prev[list] as Entry<L>[];
      const next = asBefore(entries, id, copy?.before as Entry<L> | undefined, isBlank);
      return { ...prev, ...(next.length < entries.length && copy?.withAdd), [list]: next };
    });
  };

  /** A field of the profile itself is about to change. */
  const keepField = (field: keyof ProfileData) => {
    if ((SELF_EMPLOYMENT as readonly string[]).includes(field)) {
      keepPart('selfEmployment', readSelfEmployment);
    }
  };
  const forgetSelfEmployment = () => {
    copies.delete('selfEmployment');
  };
  const cancelSelfEmployment = () => {
    const before = take('selfEmployment')?.before as Partial<ProfileData> | undefined;
    if (before) setProfileData((prev) => ({ ...prev, ...before }));
  };

  /** `profile` was loaded or saved: from now on Cancel goes back to that. */
  const goBackTo = (profile: ProfileData) => {
    for (const [key, { read }] of copies) copies.set(key, { read, before: read(profile) });
  };

  return {
    keep,
    added,
    forget,
    takeEntry,
    cancel,
    keepField,
    forgetSelfEmployment,
    cancelSelfEmployment,
    goBackTo,
    clear: () => copies.clear(),
  };
}

export type EntryEdits = ReturnType<typeof createEntryEdits>;
