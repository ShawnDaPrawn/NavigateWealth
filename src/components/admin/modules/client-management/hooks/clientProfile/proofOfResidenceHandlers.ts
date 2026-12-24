/**
 * Proof of residence: edit and remove a saved reference.
 *
 * Split out of `useClientProfile.ts` (1,523 lines), where nine collection
 * editors shared one hook body. These are plain functions over the profile
 * state, not hooks — the region contains no `useState`, `useCallback` or
 * `useEffect`, which is what makes moving it out of the hook body legal.
 *
 * The hook still owns the state; this owns the operations on one slice of it.
 */
import type { Dispatch, SetStateAction } from 'react';
import { ProfileData } from '../../types';

interface Deps {
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
  setProofOfResidenceInEditMode: Dispatch<SetStateAction<boolean>>;
  setProofOfResidenceToDelete: Dispatch<SetStateAction<boolean>>;
}

export function createProofOfResidenceHandlers({
  setProfileData,
  setProofOfResidenceInEditMode,
  setProofOfResidenceToDelete,
}: Deps) {
  const editProofOfResidence = () => {
    setProofOfResidenceInEditMode(true);
  };

  const saveProofOfResidence = (): boolean => {
    setProofOfResidenceInEditMode(false);
    return true;
  };

  const confirmDeleteProofOfResidence = () => {
    setProofOfResidenceToDelete(true);
  };

  const removeProofOfResidence = () => {
    setProfileData((prev) => ({
      ...prev,
      proofOfResidenceUploaded: false,
      // Partial profile patches omit undefined values. Explicitly clear both fields.
      proofOfResidenceFileName: '',
      proofOfResidencePath: '',
    }));
    setProofOfResidenceToDelete(false);
    setProofOfResidenceInEditMode(false);
  };

  return {
    editProofOfResidence,
    saveProofOfResidence,
    confirmDeleteProofOfResidence,
    removeProofOfResidence,
  };
}
