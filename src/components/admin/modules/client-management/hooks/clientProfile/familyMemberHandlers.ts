/**
 * Family members and dependants.
 *
 * Split out of `useClientProfile.ts` (1,523 lines), where nine collection
 * editors shared one hook body. These are plain functions over the profile
 * state, not hooks — the region contains no `useState`, `useCallback` or
 * `useEffect`, which is what makes moving it out of the hook body legal.
 *
 * The hook still owns the state; this owns the operations on one slice of it.
 */
import type { Dispatch, SetStateAction } from 'react';
import { ProfileData, FamilyMember } from '../../types';
import type { EntryEdits } from './entryEdits';
import { newEntry } from '../../../../../../shared/client-profile';

interface Deps {
  edits: EntryEdits;
  familyMemberToDelete: string | null;
  setFamilyMemberToDelete: Dispatch<SetStateAction<string | null>>;
  setFamilyMembersInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
}

export function createFamilyMemberHandlers({
  edits,
  familyMemberToDelete,
  setFamilyMemberToDelete,
  setFamilyMembersInEditMode,
  setProfileData,
}: Deps) {
  const addFamilyMember = () => {
    const newMember: FamilyMember = newEntry('familyMembers');
    edits.added('familyMembers', newMember.id);
    setProfileData((prev) => ({
      ...prev,
      familyMembers: [...prev.familyMembers, newMember],
    }));
    setFamilyMembersInEditMode((prev) => new Set([...prev, newMember.id]));
  };

  const confirmDeleteFamilyMember = (id: string) => {
    setFamilyMemberToDelete(id);
  };

  const removeFamilyMember = () => {
    if (!familyMemberToDelete) return;
    edits.forget('familyMembers', familyMemberToDelete);
    setProfileData((prev) => ({
      ...prev,
      familyMembers: prev.familyMembers.filter((member) => member.id !== familyMemberToDelete),
    }));
    setFamilyMembersInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(familyMemberToDelete);
      return newSet;
    });
    setFamilyMemberToDelete(null);
  };

  const updateFamilyMember = (id: string, updates: Partial<FamilyMember>) => {
    edits.keep('familyMembers', id);
    setProfileData((prev) => ({
      ...prev,
      familyMembers: prev.familyMembers.map((member) =>
        member.id === id ? { ...member, ...updates } : member,
      ),
    }));
  };

  const saveFamilyMember = (id: string): boolean => {
    if (!edits.finish('familyMembers', id)) return false;
    setFamilyMembersInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    return true;
  };

  const editFamilyMember = (id: string) => {
    edits.forget('familyMembers', id);
    setFamilyMembersInEditMode((prev) => new Set([...prev, id]));
  };

  const cancelEditFamilyMember = (id: string) => {
    edits.cancel('familyMembers', id);
    setFamilyMembersInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
  };

  return {
    addFamilyMember,
    confirmDeleteFamilyMember,
    removeFamilyMember,
    updateFamilyMember,
    saveFamilyMember,
    editFamilyMember,
    cancelEditFamilyMember,
  };
}
