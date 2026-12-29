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
import { toast } from 'sonner';
import type { ProfileData } from '../../types';
import {
  type EntryList,
  entryProblem,
  hasNoMainFields,
  isUntouched,
} from '../../../../../../shared/client-profile';

type Entry<L extends EntryList> = ProfileData[L][number];
type ReadPart = (profile: ProfileData) => unknown;

interface Copy {
  read: ReadPart;
  before: unknown;
  /** Only for an entry that "Add" put on the profile. */
  added?: { list: EntryList; withAdd: Partial<ProfileData> };
}

const SELF_EMPLOYMENT = [
  'selfEmployedCompanyName',
  'selfEmployedIndustry',
  'selfEmployedDescription',
] as const;

const readSelfEmployment: ReadPart = (profile) =>
  Object.fromEntries(SELF_EMPLOYMENT.map((field) => [field, profile[field]]));

/** `entries` with one entry as it was `before`, or without it when that is blank. */
export function asBefore<T extends { id: string }>(
  list: EntryList,
  entries: T[],
  id: string,
  before: T | undefined,
): T[] {
  return entries.flatMap((entry) => {
    if (entry.id !== id) return [entry];
    const kept = before ?? entry;
    return hasNoMainFields(list, kept) ? [] : [kept];
  });
}

export function createEntryEdits(
  onScreen: MutableRefObject<ProfileData>,
  setProfileData: Dispatch<SetStateAction<ProfileData>>,
) {
  const copies = new Map<string, Copy>();

  const keepPart = (key: string, read: ReadPart) => {
    if (!copies.has(key)) copies.set(key, { read, before: read(onScreen.current) });
  };
  const take = (key: string) => {
    const copy = copies.get(key);
    copies.delete(key);
    return copy;
  };
  const entryOf = (list: EntryList, id: string) => (profile: ProfileData) =>
    (profile[list] as Array<{ id: string }>).find((entry) => entry.id === id);

  /** The entry is about to change. */
  const keep = (list: EntryList, id: string) => keepPart(`${list}:${id}`, entryOf(list, id));

  /**
   * The entry was only just added: there is nothing to go back to. One that was
   * partly filled in stays after Cancel, so that it can be corrected. `withAdd`
   * is what else adding it changed, as it was: a blank one takes that along.
   */
  const added = (list: EntryList, id: string, withAdd: Partial<ProfileData> = {}) => {
    copies.set(`${list}:${id}`, {
      read: entryOf(list, id),
      before: undefined,
      added: { list, withAdd },
    });
  };

  /** Edit was pressed, or the entry was saved or removed. */
  const forget = (list: EntryList, id: string) => {
    copies.delete(`${list}:${id}`);
  };

  /** The entry as it was before the edit, once; undefined when it did not change. */
  const takeEntry = <L extends EntryList>(list: L, id: string) =>
    take(`${list}:${id}`)?.before as Entry<L> | undefined;

  /** Cancel: put the entry back, or take it off the list when it was blank. */
  const cancel = <L extends EntryList>(list: L, id: string) => {
    const copy = take(`${list}:${id}`);
    setProfileData((prev) => {
      const entries = prev[list] as Entry<L>[];
      const next = asBefore(list, entries, id, copy?.before as Entry<L> | undefined);
      return { ...prev, ...(next.length < entries.length && copy?.added?.withAdd), [list]: next };
    });
  };

  /** The entry's own Save: says what is still missing, or closes the edit. */
  const finish = (list: EntryList, id: string): boolean => {
    const entry = entryOf(list, id)(onScreen.current);
    const problem = entry && entryProblem(list, entry);
    if (problem) toast.error(problem);
    if (!entry || problem) return false;
    forget(list, id);
    return true;
  };

  /**
   * The forms that "Add" opened and nobody has filled in yet. They stand on the
   * screen, but they are not part of the client's profile: `filledIn` is what
   * gets compared and stored, and `withEmptyForms` puts them back on a profile
   * that was loaded or stored behind them.
   */
  const emptyForms = (screen = onScreen.current) =>
    [...copies.values()].flatMap(({ read, added: form }) => {
      const entry = form && (read(screen) as { id: string } | undefined);
      return entry && isUntouched(form.list, entry) ? [{ ...form, entry }] : [];
    });

  const filledIn = (screen: ProfileData): ProfileData => {
    let profile = screen;
    for (const { list, entry, withAdd } of emptyForms(screen)) {
      const entries = profile[list] as Array<{ id: string }>;
      profile = { ...profile, ...withAdd, [list]: entries.filter(({ id }) => id !== entry.id) };
    }
    return profile;
  };

  const withEmptyForms = (profile: ProfileData, screen: ProfileData): ProfileData => {
    let next = profile;
    for (const { list, entry, withAdd } of emptyForms(screen)) {
      const fields = Object.keys(withAdd) as Array<keyof ProfileData>;
      const shown = Object.fromEntries(fields.map((field) => [field, screen[field]]));
      next = { ...next, ...shown, [list]: [...next[list], entry] };
    }
    return next;
  };

  /** A field of the profile itself is about to change. */
  const keepField = (field: keyof ProfileData) => {
    if ((SELF_EMPLOYMENT as readonly string[]).includes(field)) {
      keepPart('selfEmployment', readSelfEmployment);
    }
    // Answered by hand after "Add" had set it: a form left empty no longer
    // takes it back to what it was before.
    for (const { added: form } of copies.values()) if (form) delete form.withAdd[field];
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
    for (const [key, copy] of copies) copies.set(key, { ...copy, before: copy.read(profile) });
  };

  return {
    keep,
    added,
    forget,
    takeEntry,
    cancel,
    finish,
    emptyForms,
    filledIn,
    withEmptyForms,
    keepField,
    forgetSelfEmployment,
    cancelSelfEmployment,
    goBackTo,
    clear: () => copies.clear(),
  };
}

export type EntryEdits = ReturnType<typeof createEntryEdits>;
