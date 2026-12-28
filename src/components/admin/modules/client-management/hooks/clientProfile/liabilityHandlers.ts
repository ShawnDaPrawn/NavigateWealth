/**
 * Liabilities.
 *
 * Split out of `useClientProfile.ts` (1,523 lines), where nine collection
 * editors shared one hook body. These are plain functions over the profile
 * state, not hooks — the region contains no `useState`, `useCallback` or
 * `useEffect`, which is what makes moving it out of the hook body legal.
 *
 * The hook still owns the state; this owns the operations on one slice of it.
 */
import type { Dispatch, SetStateAction } from 'react';
import { ProfileData, Liability } from '../../types';
import type { EntryEdits } from './entryEdits';
import { newEntry } from '../../../../../../shared/client-profile';

interface Deps {
  edits: EntryEdits;
  liabilityToDelete: string | null;
  setLiabilitiesInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setLiabilityToDelete: Dispatch<SetStateAction<string | null>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
}

export function createLiabilityHandlers({
  edits,
  liabilityToDelete,
  setLiabilitiesInEditMode,
  setLiabilityToDelete,
  setProfileData,
}: Deps) {
  const addLiability = () => {
    const newLiability: Liability = newEntry('liabilities');
    edits.added('liabilities', newLiability.id);
    setProfileData((prev) => ({
      ...prev,
      liabilities: [...prev.liabilities, newLiability],
    }));
    setLiabilitiesInEditMode((prev) => new Set([...prev, newLiability.id]));
  };

  const confirmDeleteLiability = (id: string) => {
    setLiabilityToDelete(id);
  };

  const removeLiability = () => {
    if (!liabilityToDelete) return;
    edits.forget('liabilities', liabilityToDelete);
    setProfileData((prev) => ({
      ...prev,
      liabilities: prev.liabilities.filter((liability) => liability.id !== liabilityToDelete),
    }));
    setLiabilitiesInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(liabilityToDelete);
      return newSet;
    });
    setLiabilityToDelete(null);
  };

  const updateLiability = (id: string, updates: Partial<Liability>) => {
    edits.keep('liabilities', id);
    setProfileData((prev) => ({
      ...prev,
      liabilities: prev.liabilities.map((liability) =>
        liability.id === id ? { ...liability, ...updates } : liability,
      ),
    }));
  };

  const saveLiability = (id: string): boolean => {
    if (!edits.finish('liabilities', id)) return false;
    setLiabilitiesInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    return true;
  };

  const editLiability = (id: string) => {
    edits.forget('liabilities', id);
    setLiabilitiesInEditMode((prev) => new Set([...prev, id]));
  };

  const cancelEditLiability = (id: string) => {
    edits.cancel('liabilities', id);
    setLiabilitiesInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
  };

  return {
    addLiability,
    confirmDeleteLiability,
    removeLiability,
    updateLiability,
    saveLiability,
    editLiability,
    cancelEditLiability,
  };
}
