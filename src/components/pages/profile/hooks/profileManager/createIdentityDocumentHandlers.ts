/**
 * Identity documents: add, upload, edit, delete, and the type label/icon lookups.
 *
 * Split out of `useProfileManager.ts` (1,126 lines), following the
 * clientProfile factory pattern: plain functions over the profile state —
 * no useState/useCallback/useEffect in this region, which is what makes
 * moving it out of the hook body legal. The hook still owns the state.
 */
import type { Dispatch, SetStateAction } from 'react';
import { IdCard, FileText, CreditCard } from 'lucide-react';
import type { ProfileData, IdentityDocument, IdentityDocumentType } from '../../types';
import { createIdentityDocument } from '../../profileHandlers';
import { entryProblem, hasNoMainFields } from '@/shared/client-profile';
import type { StoreFile } from '@/hooks/useProofOfResidenceUpload';
import { toast } from 'sonner';

// ============================================================================
// Hook Input
// ============================================================================

interface Deps {
  profileData: ProfileData;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
  setIdentityDocToDelete: Dispatch<SetStateAction<string | null>>;
  setIdentityDocsInEditMode: Dispatch<SetStateAction<Set<string>>>;
  /** Each open document as it was when Edit was pressed, for Cancel. */
  beforeEdit: Map<string, IdentityDocument>;
  storeFile: StoreFile;
  /** Give up on the file that is being stored for this document. */
  cancelUpload: (id: string) => void;
}

export function createIdentityDocumentHandlers({
  profileData,
  setProfileData,
  setIdentityDocToDelete,
  setIdentityDocsInEditMode,
  beforeEdit,
  storeFile,
  cancelUpload,
}: Deps) {
  const hasDocumentType = (type: IdentityDocumentType) =>
    profileData.identityDocuments.some((doc) => doc.type === type);

  const addIdentityDocument = (type: IdentityDocumentType) => {
    if (profileData.identityDocuments.some((doc) => doc.type === type)) {
      const typeNames = {
        'national-id': 'National ID',
        passport: 'Passport',
        'drivers-license': "Driver's License",
      };
      toast.error(
        `You have already added a ${typeNames[type]}. Only one document of each type is allowed.`,
      );
      return;
    }
    const newDoc: IdentityDocument = createIdentityDocument(type);
    setProfileData((prev) => ({
      ...prev,
      identityDocuments: [...prev.identityDocuments, newDoc],
    }));
    setIdentityDocsInEditMode((prev) => new Set([...prev, newDoc.id]));
  };

  const handleDocumentUpload = async (id: string, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = ''; // Permit choosing the same file again after an error.
    await storeFile(id, file, (fileUrl) => {
      updateIdentityDocument(id, {
        fileName: file.name,
        fileSize: file.size,
        fileUrl,
        uploadDate: new Date().toISOString(),
        isVerified: false,
      });
      toast.success('Document uploaded successfully');
    });
  };

  const updateIdentityDocument = (id: string, updates: Partial<IdentityDocument>) => {
    setProfileData((prev) => ({
      ...prev,
      identityDocuments: prev.identityDocuments.map((doc) =>
        doc.id === id ? { ...doc, ...updates } : doc,
      ),
    }));
  };

  const confirmDeleteIdentityDocument = (id: string) => {
    setIdentityDocToDelete(id);
  };

  const removeIdentityDocument = (id: string) => {
    setProfileData((prev) => ({
      ...prev,
      identityDocuments: prev.identityDocuments.filter((doc) => doc.id !== id),
    }));
    beforeEdit.delete(id);
    setIdentityDocsInEditMode((prev) => {
      const s = new Set(prev);
      s.delete(id);
      return s;
    });
    setIdentityDocToDelete(null);
  };

  const saveIdentityDocument = (id: string) => {
    const doc = profileData.identityDocuments.find((d) => d.id === id);
    const problem = doc && entryProblem('identityDocuments', doc);
    if (problem) {
      toast.error(problem);
      return;
    }
    beforeEdit.delete(id);
    setIdentityDocsInEditMode((prev) => {
      const s = new Set(prev);
      s.delete(id);
      return s;
    });
  };

  const cancelEditIdentityDocument = (id: string) => {
    const before = beforeEdit.get(id);
    beforeEdit.delete(id);
    cancelUpload(id);
    setProfileData((prev) => {
      if (before) {
        return {
          ...prev,
          identityDocuments: prev.identityDocuments.map((d) => (d.id === id ? before : d)),
        };
      }
      const doc = prev.identityDocuments.find((d) => d.id === id);
      if (doc && hasNoMainFields('identityDocuments', doc)) {
        return { ...prev, identityDocuments: prev.identityDocuments.filter((d) => d.id !== id) };
      }
      return prev;
    });
    setIdentityDocsInEditMode((prev) => {
      const s = new Set(prev);
      s.delete(id);
      return s;
    });
  };

  const editIdentityDocument = (id: string) => {
    const doc = profileData.identityDocuments.find((d) => d.id === id);
    if (doc) beforeEdit.set(id, doc);
    setIdentityDocsInEditMode((prev) => new Set([...prev, id]));
  };

  // ── Document type helpers ───────────────────────────────────────

  const getDocumentTypeLabel = (type: IdentityDocumentType): string => {
    switch (type) {
      case 'national-id':
        return 'National ID Card';
      case 'passport':
        return 'Passport';
      case 'drivers-license':
        return "Driver's License";
      default:
        return type;
    }
  };

  const getDocumentTypeIcon = (
    type: IdentityDocumentType,
  ): { icon: React.ElementType; color: string } => {
    switch (type) {
      case 'national-id':
        return { icon: IdCard, color: 'purple' };
      case 'passport':
        return { icon: FileText, color: 'blue' };
      case 'drivers-license':
        return { icon: CreditCard, color: 'amber' };
      default:
        return { icon: FileText, color: 'gray' };
    }
  };

  // ══════════════════════════════════════════════════════════════════
  // Proof of Residence Handlers
  // ══════════════════════════════════════════════════════════════════

  return {
    hasDocumentType,
    addIdentityDocument,
    handleDocumentUpload,
    updateIdentityDocument,
    confirmDeleteIdentityDocument,
    removeIdentityDocument,
    saveIdentityDocument,
    cancelEditIdentityDocument,
    editIdentityDocument,
    getDocumentTypeLabel,
    getDocumentTypeIcon,
  };
}
