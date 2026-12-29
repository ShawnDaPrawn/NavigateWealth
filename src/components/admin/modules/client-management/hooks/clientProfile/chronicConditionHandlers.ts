/**
 * Chronic conditions.
 *
 * Split out of `useClientProfile.ts` (1,523 lines), where nine collection
 * editors shared one hook body. These are plain functions over the profile
 * state, not hooks — the region contains no `useState`, `useCallback` or
 * `useEffect`, which is what makes moving it out of the hook body legal.
 *
 * The hook still owns the state; this owns the operations on one slice of it.
 */
import type { Dispatch, SetStateAction } from 'react';
import { ProfileData, ChronicCondition } from '../../types';
import type { EntryEdits } from './entryEdits';
import { newEntry } from '../../../../../../shared/client-profile';

interface Deps {
  edits: EntryEdits;
  chronicConditionToDelete: string | null;
  profileData: ProfileData;
  setChronicConditionToDelete: Dispatch<SetStateAction<string | null>>;
  setChronicConditionsInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
}

export function createChronicConditionHandlers({
  edits,
  chronicConditionToDelete,
  profileData,
  setChronicConditionToDelete,
  setChronicConditionsInEditMode,
  setProfileData,
}: Deps) {
  const addChronicCondition = () => {
    const newCondition: ChronicCondition = newEntry('chronicConditions');
    edits.added('chronicConditions', newCondition.id, {
      hasChronicConditions: profileData.hasChronicConditions,
    });
    setProfileData((prev) => ({
      ...prev,
      // The list only shows while this is on: "Add condition" on the Health
      // card used to add a row nobody could see.
      hasChronicConditions: true,
      chronicConditions: [...prev.chronicConditions, newCondition],
    }));
    setChronicConditionsInEditMode((prev) => new Set([...prev, newCondition.id]));
  };

  const confirmDeleteChronicCondition = (id: string) => {
    setChronicConditionToDelete(id);
  };

  const removeChronicCondition = () => {
    if (!chronicConditionToDelete) return;
    edits.forget('chronicConditions', chronicConditionToDelete);
    setProfileData((prev) => ({
      ...prev,
      chronicConditions: prev.chronicConditions.filter(
        (condition) => condition.id !== chronicConditionToDelete,
      ),
    }));
    setChronicConditionsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(chronicConditionToDelete);
      return newSet;
    });
    setChronicConditionToDelete(null);
  };

  const updateChronicCondition = (id: string, updates: Partial<ChronicCondition>) => {
    edits.keep('chronicConditions', id);
    setProfileData((prev) => ({
      ...prev,
      chronicConditions: prev.chronicConditions.map((condition) =>
        condition.id === id ? { ...condition, ...updates } : condition,
      ),
    }));
  };

  const saveChronicCondition = (id: string): boolean => {
    if (!edits.finish('chronicConditions', id)) return false;
    setChronicConditionsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    return true;
  };

  const editChronicCondition = (id: string) => {
    edits.forget('chronicConditions', id);
    setChronicConditionsInEditMode((prev) => new Set([...prev, id]));
  };

  const cancelEditChronicCondition = (id: string) => {
    edits.cancel('chronicConditions', id);
    setChronicConditionsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
  };

  return {
    addChronicCondition,
    confirmDeleteChronicCondition,
    removeChronicCondition,
    updateChronicCondition,
    saveChronicCondition,
    editChronicCondition,
    cancelEditChronicCondition,
  };
}
