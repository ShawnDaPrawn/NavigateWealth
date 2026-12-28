/**
 * Assets.
 *
 * Split out of `useClientProfile.ts` (1,523 lines), where nine collection
 * editors shared one hook body. These are plain functions over the profile
 * state, not hooks — the region contains no `useState`, `useCallback` or
 * `useEffect`, which is what makes moving it out of the hook body legal.
 *
 * The hook still owns the state; this owns the operations on one slice of it.
 */
import type { Dispatch, SetStateAction } from 'react';
import { ProfileData, Asset } from '../../types';
import type { EntryEdits } from './entryEdits';
import { newEntry } from '../../../../../../shared/client-profile';

interface Deps {
  edits: EntryEdits;
  assetToDelete: string | null;
  setAssetToDelete: Dispatch<SetStateAction<string | null>>;
  setAssetsInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
}

export function createAssetHandlers({
  edits,
  assetToDelete,
  setAssetToDelete,
  setAssetsInEditMode,
  setProfileData,
}: Deps) {
  const addAsset = () => {
    const newAsset: Asset = newEntry('assets');
    edits.added('assets', newAsset.id);
    setProfileData((prev) => ({
      ...prev,
      assets: [...prev.assets, newAsset],
    }));
    setAssetsInEditMode((prev) => new Set([...prev, newAsset.id]));
  };

  const confirmDeleteAsset = (id: string) => {
    setAssetToDelete(id);
  };

  const removeAsset = () => {
    if (!assetToDelete) return;
    edits.forget('assets', assetToDelete);
    setProfileData((prev) => ({
      ...prev,
      assets: prev.assets.filter((asset) => asset.id !== assetToDelete),
    }));
    setAssetsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(assetToDelete);
      return newSet;
    });
    setAssetToDelete(null);
  };

  const updateAsset = (id: string, updates: Partial<Asset>) => {
    edits.keep('assets', id);
    setProfileData((prev) => ({
      ...prev,
      assets: prev.assets.map((asset) => (asset.id === id ? { ...asset, ...updates } : asset)),
    }));
  };

  const saveAsset = (id: string): boolean => {
    if (!edits.finish('assets', id)) return false;
    setAssetsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    return true;
  };

  const editAsset = (id: string) => {
    edits.forget('assets', id);
    setAssetsInEditMode((prev) => new Set([...prev, id]));
  };

  const cancelEditAsset = (id: string) => {
    edits.cancel('assets', id);
    setAssetsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
  };

  return {
    addAsset,
    confirmDeleteAsset,
    removeAsset,
    updateAsset,
    saveAsset,
    editAsset,
    cancelEditAsset,
  };
}
