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
import {
  occupationalDutiesError,
  withPrimaryEmployer,
} from '../../../../../../shared/client-profile';

interface Deps {
  employerToDelete: string | null;
  profileData: ProfileData;
  setEmployerToDelete: Dispatch<SetStateAction<string | null>>;
  setEmployersInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
  setSelfEmployedInEditMode: Dispatch<SetStateAction<boolean>>;
}

export function createEmployerHandlers({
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

    setEmployersInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    return true;
  };

  const editEmployer = (id: string) => {
    setEmployersInEditMode((prev) => new Set([...prev, id]));
  };

  const cancelEditEmployer = (id: string) => {
    const employer = profileData.employers.find((e) => e.id === id);

    if (employer && !employer.employerName && !employer.jobTitle && !employer.industry) {
      setProfileData((prev) => ({
        ...prev,
        employers: withPrimaryEmployer(prev.employers.filter((e) => e.id !== id)),
      }));
      setEmployersInEditMode((prev) => {
        const newSet = new Set(prev);
        newSet.delete(id);
        return newSet;
      });
      return;
    }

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
    setSelfEmployedInEditMode(false);
    return true;
  };

  const cancelEditSelfEmployed = () => {
    setSelfEmployedInEditMode(false);
  };

  const editSelfEmployed = () => {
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
