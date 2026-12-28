/**
 * Identity documents: upload, edit, delete.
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
import { ProfileData, IdentityDocument, IdentityDocumentType } from '../../types';
import { IdCard, FileText, CreditCard, Home, ReceiptText } from 'lucide-react';
import type { StoreFile } from '@/hooks/useProofOfResidenceUpload';
import type { EntryEdits } from './entryEdits';

interface Deps {
  /** Give up on the file that is being stored for this document. */
  cancelUpload: (id: string) => void;
  edits: EntryEdits;
  profileData: ProfileData;
  setIdentityDocToDelete: Dispatch<SetStateAction<string | null>>;
  setIdentityDocsInEditMode: Dispatch<SetStateAction<Set<string>>>;
  setProfileData: Dispatch<SetStateAction<ProfileData>>;
  storeFile: StoreFile;
}

export function createIdentityDocumentHandlers({
  cancelUpload,
  edits,
  profileData,
  setIdentityDocToDelete,
  setIdentityDocsInEditMode,
  setProfileData,
  storeFile,
}: Deps) {
  const hasDocumentType = (type: IdentityDocumentType) => {
    return profileData.identityDocuments.some((doc) => doc.type === type);
  };

  const addIdentityDocument = (type: IdentityDocumentType) => {
    if (hasDocumentType(type)) {
      const typeNames: Record<IdentityDocumentType, string> = {
        'national-id': 'National ID',
        passport: 'Passport',
        'drivers-license': "Driver's License",
        'proof-of-residence': 'Proof of Residence',
        'proof-primary-bank-account': 'Proof of Primary Bank Account',
        'utility-bill': 'Utility Bill',
      };
      toast.error(
        `Client already has a ${typeNames[type]}. Only one document of each type is allowed.`,
      );
      return;
    }

    const newDoc: IdentityDocument = {
      id: Date.now().toString(),
      type,
      number: '',
      countryOfIssue: 'South Africa',
      expiryDate: '',
      isVerified: false,
    };
    edits.added('identityDocuments', newDoc.id);
    setProfileData((prev) => ({
      ...prev,
      identityDocuments: [...prev.identityDocuments, newDoc],
    }));
    setIdentityDocsInEditMode((prev) => new Set([...prev, newDoc.id]));
  };

  const handleDocumentUpload = async (id: string, event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await storeFile(id, file, (fileUrl) => {
      updateIdentityDocument(id, {
        fileName: file.name,
        fileUrl,
        fileSize: file.size,
        uploadDate: new Date().toISOString(),
        isVerified: false,
      });
      toast.success(`Document "${file.name}" uploaded successfully`);
    });
  };

  const updateIdentityDocument = (id: string, updates: Partial<IdentityDocument>) => {
    edits.keep('identityDocuments', id);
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
    edits.forget('identityDocuments', id);
    setProfileData((prev) => ({
      ...prev,
      identityDocuments: prev.identityDocuments.filter((doc) => doc.id !== id),
    }));
    setIdentityDocsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    setIdentityDocToDelete(null);
  };

  const saveIdentityDocument = (id: string): boolean => {
    const doc = profileData.identityDocuments.find((d) => d.id === id);

    if (doc?.type === 'national-id') {
      if (!doc.number || !doc.fileName) {
        toast.error('Please fill in the ID number and upload the document before saving');
        return false;
      }
    }

    if (
      doc &&
      ['proof-of-residence', 'proof-primary-bank-account', 'utility-bill'].includes(doc.type) &&
      !doc.fileName
    ) {
      toast.error('Please upload the document before saving');
      return false;
    }

    edits.forget('identityDocuments', id);
    setIdentityDocsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
    return true;
  };

  const cancelEditIdentityDocument = (id: string) => {
    cancelUpload(id);
    edits.cancel('identityDocuments', id, (doc) => !doc.number && !doc.fileName);
    setIdentityDocsInEditMode((prev) => {
      const newSet = new Set(prev);
      newSet.delete(id);
      return newSet;
    });
  };

  const editIdentityDocument = (id: string) => {
    edits.forget('identityDocuments', id);
    setIdentityDocsInEditMode((prev) => new Set([...prev, id]));
  };

  const getDocumentTypeLabel = (type: IdentityDocumentType) => {
    switch (type) {
      case 'national-id':
        return 'Identity';
      case 'passport':
        return 'Passport';
      case 'drivers-license':
        return "Driver's License";
      case 'proof-of-residence':
        return 'Proof of Residence';
      case 'proof-primary-bank-account':
        return 'Proof of Primary Bank Account';
      case 'utility-bill':
        return 'Utility Bill';
      default:
        return type;
    }
  };

  const getDocumentTypeIcon = (type: IdentityDocumentType) => {
    switch (type) {
      case 'national-id':
        return { icon: IdCard, color: 'purple' };
      case 'passport':
        return { icon: FileText, color: 'blue' };
      case 'drivers-license':
        return { icon: CreditCard, color: 'amber' };
      case 'proof-of-residence':
        return { icon: Home, color: 'green' };
      case 'proof-primary-bank-account':
        return { icon: CreditCard, color: 'blue' };
      case 'utility-bill':
        return { icon: ReceiptText, color: 'amber' };
      default:
        return { icon: FileText, color: 'gray' };
    }
  };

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
