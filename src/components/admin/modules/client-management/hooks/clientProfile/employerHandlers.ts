/**
 * Employers and self-employment.
 *
 * Split out of `useClientProfile.ts` (1,523 lines), where nine collection
 * editors shared one hook body. These are plain functions over the profile
 * state, not hooks — the region contains no `useState`, `useCallback` or
 * `useEffect`, which is what makes moving it out of the hook body legal.
 *
 * The hook still owns the state; this owns the operations on one slice of it.
 */
import type { Dispatch, SetStateAction } from 'react';
import { toast } from 'sonner';
import { ProfileData, Employer } from '../../types';
import { asBefore, type EntryEdits } from './entryEdits';
import {
  occupationalDutiesError,
  withPrimaryEmployer,
} from '../../../../../../shared/client-profile';

interface Deps {
  edits: EntryEdits;
  employerToDelete: string | null;
  profileData: ProfileData;
  setEmployerToDelete: Dispatch<SetStateAction<string | null>>;
  setEmployersInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
  setSelfEmployedInEditMode: Dispatch<SetStateAction<boolean>>;
}

export function createEmployerHandlers({
  edits,
  employerToDelete,
  profileData,
  setEmployerToDelete,
  setEmployersInEditMode,
  setProfileData,
  setSelfEmployedInEditMode,
}: Deps) {
  const addEmployer = () => {
    const newEmployer: Employer = {
      id: Date.now().toString(),
      jobTitle: '',
      employerName: '',
      industry: '',
    };
    edits.added('employers', newEmployer.id);
    setProfileData((prev) => ({
      ...prev,
      employers: withPrimaryEmployer([...prev.employers, newEmployer]),
    }));
    setEmployersInEditMode((prev) => new Set([...prev, newEmployer.id]));
  };

  const confirmDeleteEmployer = (id: string) => {
    setEmployerToDelete(id);
  };

  const removeEmployer = () => {
    if (!employerToDelete) return;
    edits.forget('employers', employerToDelete);
    setProfileData((prev) => ({
      ...prev,
      // Deleting the primary employer promotes the next one.
      employers: withPrimaryEmployer(
        prev.employers.filter((employer) => employer.id !== employerToDelete),
      ),
    }));
    setEmployersInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(employerToDelete);
      return newSet;
    });
    setEmployerToDelete(null);
  };

  const updateEmployer = (id: string, updates: Partial<Employer>) => {
    edits.keep('employers', id);
    setProfileData((prev) => ({
      ...prev,
      employers: prev.employers.map((employer) =>
        employer.id === id ? { ...employer, ...updates } : employer,
      ),
    }));
  };

  /** Make `id` the client's primary employer; every other becomes secondary. */
  const setPrimaryEmployer = (id: string) => {
    setProfileData((prev) => ({
      ...prev,
      employers: withPrimaryEmployer(prev.employers, id),
    }));
  };

  const saveEmployer = (id: string): boolean => {
    const employer = profileData.employers.find((e) => e.id === id);

    if (!employer?.employerName || !employer?.jobTitle || !employer?.industry) {
      toast.error(
        'Please fill in all required fields (Employer Name, Job Title, and Industry) before saving',
      );
      return false;
    }

    const dutiesError = occupationalDutiesError(employer.occupationalDuties);
    if (dutiesError) {
      toast.error(dutiesError);
      return false;
    }

    edits.forget('employers', id);
    setEmployersInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    return true;
  };

  const editEmployer = (id: string) => {
    edits.forget('employers', id);
    setEmployersInEditMode((prev) => new Set([...prev, id]));
  };

  const cancelEditEmployer = (id: string) => {
    const before = edits.takeEntry('employers', id);
    setProfileData((prev) => {
      // Which employer is the primary one has its own button, for the list as a
      // whole: it is not part of the edit, and stays as it is now.
      const isPrimary = prev.employers.find((employer) => employer.id === id)?.isPrimary;
      const employers = asBefore(
        prev.employers,
        id,
        before && { ...before, isPrimary },
        (employer) => !employer.employerName && !employer.jobTitle && !employer.industry,
      );
      const removed = employers.length < prev.employers.length;
      return { ...prev, employers: removed ? withPrimaryEmployer(employers) : employers };
    });
    setEmployersInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
  };

  const saveSelfEmployed = (): boolean => {
    if (!profileData.selfEmployedIndustry || !profileData.selfEmployedDescription) {
      toast.error(
        'Please fill in all required fields (Industry and Business Description) before saving',
      );
      return false;
    }
    edits.forgetSelfEmployment();
    setSelfEmployedInEditMode(false);
    return true;
  };

  const cancelEditSelfEmployed = () => {
    edits.cancelSelfEmployment();
    setSelfEmployedInEditMode(false);
  };

  const editSelfEmployed = () => {
    edits.forgetSelfEmployment();
    setSelfEmployedInEditMode(true);
  };

  return {
    addEmployer,
    confirmDeleteEmployer,
    removeEmployer,
    updateEmployer,
    setPrimaryEmployer,
    saveEmployer,
    editEmployer,
    cancelEditEmployer,
    saveSelfEmployed,
    cancelEditSelfEmployed,
    editSelfEmployed,
  };
}
