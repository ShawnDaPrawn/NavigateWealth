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
import { toast } from 'sonner';
import { ProfileData, Liability } from '../../types';
import type { EntryEdits } from './entryEdits';

interface Deps {
  edits: EntryEdits;
  liabilityToDelete: string | null;
  profileData: ProfileData;
  setLiabilitiesInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setLiabilityToDelete: Dispatch<SetStateAction<string | null>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
}

export function createLiabilityHandlers({
  edits,
  liabilityToDelete,
  profileData,
  setLiabilitiesInEditMode,
  setLiabilityToDelete,
  setProfileData,
}: Deps) {
  const addLiability = () => {
    const newLiability: Liability = {
      id: Date.now().toString(),
      type: '',
      name: '',
      description: '',
      provider: '',
      outstandingBalance: 0,
      monthlyPayment: 0,
      interestRate: 0,
    };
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
    const liability = profileData.liabilities.find((l) => l.id === id);

    if (!liability?.type || !liability?.name || !liability?.provider) {
      toast.error(
        'Please fill in all required fields (Liability Type, Liability Name, and Provider) before saving',
      );
      return false;
    }

    if (liability.type === 'Other' && !liability.customType) {
      toast.error('For "Other" liability types, please specify the custom liability type');
      return false;
    }

    edits.forget('liabilities', id);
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
    edits.cancel(
      'liabilities',
      id,
      (liability) => !liability.type && !liability.name && !liability.provider,
    );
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
