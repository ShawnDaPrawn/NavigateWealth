/**
 * Bank accounts and proof of bank.
 *
 * Split out of `useClientProfile.ts` (1,523 lines), where nine collection
 * editors shared one hook body. These are plain functions over the profile
 * state, not hooks — the region contains no `useState`, `useCallback` or
 * `useEffect`, which is what makes moving it out of the hook body legal.
 *
 * The hook still owns the state; this owns the operations on one slice of it.
 */
import type { Dispatch, SetStateAction } from 'react';
import type { StoreFile } from '@/hooks/useProofOfResidenceUpload';
import { ProfileData, BankAccount } from '../../types';
import type { EntryEdits } from './entryEdits';
import { newEntry } from '../../../../../../shared/client-profile';

interface Deps {
  /** Give up on the file that is being stored for this account. */
  cancelUpload: (id: string) => void;
  edits: EntryEdits;
  bankAccountToDelete: string | null;
  proofOfBankToDelete: string | null;
  setBankAccountToDelete: Dispatch<SetStateAction<string | null>>;
  setBankAccountsInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
  setProofOfBankToDelete: Dispatch<SetStateAction<string | null>>;
  storeFile: StoreFile;
}

export function createBankAccountHandlers({
  cancelUpload,
  edits,
  bankAccountToDelete,
  proofOfBankToDelete,
  setBankAccountToDelete,
  setBankAccountsInEditMode,
  setProfileData,
  setProofOfBankToDelete,
  storeFile,
}: Deps) {
  const addBankAccount = () => {
    const newAccount: BankAccount = newEntry('bankAccounts');
    edits.added('bankAccounts', newAccount.id);
    setProfileData((prev) => ({
      ...prev,
      bankAccounts: [...prev.bankAccounts, newAccount],
    }));
    setBankAccountsInEditMode((prev) => new Set([...prev, newAccount.id]));
  };

  const confirmDeleteBankAccount = (id: string) => {
    setBankAccountToDelete(id);
  };

  const removeBankAccount = () => {
    if (!bankAccountToDelete) return;
    edits.forget('bankAccounts', bankAccountToDelete);
    setProfileData((prev) => ({
      ...prev,
      bankAccounts: prev.bankAccounts.filter((account) => account.id !== bankAccountToDelete),
    }));
    setBankAccountsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(bankAccountToDelete);
      return newSet;
    });
    setBankAccountToDelete(null);
  };

  const updateBankAccount = (id: string, updates: Partial<BankAccount>) => {
    edits.keep('bankAccounts', id);
    setProfileData((prev) => ({
      ...prev,
      bankAccounts: prev.bankAccounts.map((account) =>
        account.id === id ? { ...account, ...updates } : account,
      ),
    }));
  };

  const saveBankAccount = (id: string): boolean => {
    if (!edits.finish('bankAccounts', id)) return false;
    setBankAccountsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    return true;
  };

  const editBankAccount = (id: string) => {
    edits.forget('bankAccounts', id);
    setBankAccountsInEditMode((prev) => new Set([...prev, id]));
  };

  const cancelEditBankAccount = (id: string) => {
    cancelUpload(id);
    edits.cancel('bankAccounts', id);
    setBankAccountsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
  };

  const handleProofOfBankUpload = (id: string, file: File) =>
    storeFile(id, file, (path) =>
      updateBankAccount(id, { proofOfBankDocument: path, proofOfBankFileName: file.name }),
    );

  const confirmDeleteProofOfBank = (id: string) => {
    setProofOfBankToDelete(id);
  };

  const removeProofOfBank = () => {
    if (!proofOfBankToDelete) return;
    updateBankAccount(proofOfBankToDelete, {
      proofOfBankDocument: undefined,
      proofOfBankFileName: undefined,
    });
    setProofOfBankToDelete(null);
  };

  return {
    addBankAccount,
    confirmDeleteBankAccount,
    removeBankAccount,
    updateBankAccount,
    saveBankAccount,
    editBankAccount,
    cancelEditBankAccount,
    handleProofOfBankUpload,
    confirmDeleteProofOfBank,
    removeProofOfBank,
  };
}
