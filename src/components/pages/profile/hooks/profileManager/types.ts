/** What `useProfileManager` takes and returns. */
import type {
  ProfileData,
  BankAccount,
  FamilyMember,
  Asset,
  Liability,
  IdentityDocument,
  ChronicCondition,
  Employer,
  IdentityDocumentType,
  HandleInputChange,
} from '../../types';

// ============================================================================
// Hook Input
// ============================================================================

export interface UseProfileManagerInput {
  userEmail?: string;
  userFirstName?: string;
  userLastName?: string;
  /** Callback to update the auth context user details after save */
  updateUser: (updates: { firstName: string; lastName: string; email: string }) => void;
}

// ============================================================================
// Hook Return Type
// ============================================================================

export interface ProfileManagerState {
  // Core data
  profileData: ProfileData;
  setProfileData: React.Dispatch<React.SetStateAction<ProfileData>>;
  handleInputChange: HandleInputChange;
  isLoading: boolean;
  /** A file is on its way to storage. The profile is not saved until it is there. */
  uploading: boolean;
  initialLoading: boolean;
  /** The stored profile could not be read, so the form would be empty and unsaveable. */
  loadFailed: boolean;
  retryLoad: () => void;
  saveSuccess: boolean;
  setSaveSuccess: React.Dispatch<React.SetStateAction<boolean>>;
  handleSave: () => Promise<boolean>;
  handleDiscard: () => void;
  /** True when profileData has diverged from the last saved/loaded state */
  isDirty: boolean;

  // Income validation
  incomeValidationError: string;
  setIncomeValidationError: React.Dispatch<React.SetStateAction<string>>;

  // Risk Assessment
  assessmentStarted: boolean;
  setAssessmentStarted: React.Dispatch<React.SetStateAction<boolean>>;
  updateRiskQuestion: (questionNumber: number, score: number) => void;
  resetRiskAssessment: () => void;
  allQuestionsAnswered: () => boolean;

  // Bank Account CRUD
  bankAccountsInEditMode: Set<string>;
  bankAccountToDelete: string | null;
  setBankAccountToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  proofOfBankToDelete: string | null;
  setProofOfBankToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  addBankAccount: () => void;
  updateBankAccount: (id: string, updates: Partial<BankAccount>) => void;
  saveBankAccount: (id: string) => void;
  editBankAccount: (id: string) => void;
  cancelEditBankAccount: (id: string) => void;
  confirmDeleteBankAccount: (id: string) => void;
  removeBankAccount: (id: string) => void;
  handleProofOfBankUpload: (id: string, file: File) => Promise<void>;
  confirmDeleteProofOfBank: (id: string) => void;
  removeProofOfBank: (id: string) => void;

  // Family Member CRUD
  familyMembersInEditMode: Set<string>;
  familyMemberToDelete: string | null;
  setFamilyMemberToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  addFamilyMember: () => void;
  updateFamilyMember: (id: string, updates: Partial<FamilyMember>) => void;
  saveFamilyMember: (id: string) => void;
  editFamilyMember: (id: string) => void;
  cancelEditFamilyMember: (id: string) => void;
  confirmDeleteFamilyMember: (id: string) => void;
  removeFamilyMember: (id: string) => void;

  // Asset CRUD
  assetsInEditMode: Set<string>;
  assetToDelete: string | null;
  setAssetToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  addAsset: () => void;
  updateAsset: (id: string, updates: Partial<Asset>) => void;
  saveAsset: (id: string) => void;
  editAsset: (id: string) => void;
  cancelEditAsset: (id: string) => void;
  confirmDeleteAsset: (id: string) => void;
  removeAsset: (id: string) => void;

  // Liability CRUD
  liabilitiesInEditMode: Set<string>;
  liabilityToDelete: string | null;
  setLiabilityToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  addLiability: () => void;
  updateLiability: (id: string, updates: Partial<Liability>) => void;
  saveLiability: (id: string) => void;
  editLiability: (id: string) => void;
  cancelEditLiability: (id: string) => void;
  confirmDeleteLiability: (id: string) => void;
  removeLiability: (id: string) => void;

  // Chronic Condition CRUD
  chronicConditionsInEditMode: Set<string>;
  chronicConditionToDelete: string | null;
  setChronicConditionToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  addChronicCondition: () => void;
  updateChronicCondition: (id: string, updates: Partial<ChronicCondition>) => void;
  saveChronicCondition: (id: string) => void;
  editChronicCondition: (id: string) => void;
  cancelEditChronicCondition: (id: string) => void;
  confirmDeleteChronicCondition: (id: string) => void;
  removeChronicCondition: (id: string) => void;

  // Employer CRUD
  employersInEditMode: Set<string>;
  employerToDelete: string | null;
  setEmployerToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  selfEmployedInEditMode: boolean;
  addEmployer: () => void;
  updateEmployer: (id: string, updates: Partial<Employer>) => void;
  /** Make `id` the primary employer; every other becomes secondary. */
  setPrimaryEmployer: (id: string) => void;
  saveEmployer: (id: string) => void;
  editEmployer: (id: string) => void;
  cancelEditEmployer: (id: string) => void;
  confirmDeleteEmployer: (id: string) => void;
  removeEmployer: (id: string) => void;
  editSelfEmployed: () => void;
  saveSelfEmployed: () => void;
  cancelEditSelfEmployed: () => void;

  // Identity Document CRUD
  identityDocsInEditMode: Set<string>;
  identityDocToDelete: string | null;
  setIdentityDocToDelete: React.Dispatch<React.SetStateAction<string | null>>;
  hasDocumentType: (type: IdentityDocumentType) => boolean;
  addIdentityDocument: (type: IdentityDocumentType) => void;
  updateIdentityDocument: (id: string, updates: Partial<IdentityDocument>) => void;
  saveIdentityDocument: (id: string) => void;
  editIdentityDocument: (id: string) => void;
  cancelEditIdentityDocument: (id: string) => void;
  confirmDeleteIdentityDocument: (id: string) => void;
  removeIdentityDocument: (id: string) => void;
  handleDocumentUpload: (id: string, event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  getDocumentTypeLabel: (type: IdentityDocumentType) => string;
  getDocumentTypeIcon: (type: IdentityDocumentType) => { icon: React.ElementType; color: string };

  // Proof of Residence
  proofOfResidenceInEditMode: boolean;
  proofOfResidenceToDelete: boolean;
  setProofOfResidenceToDelete: React.Dispatch<React.SetStateAction<boolean>>;
  handleProofOfResidenceUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
  editProofOfResidence: () => void;
  saveProofOfResidence: () => void;
  confirmDeleteProofOfResidence: () => void;
  removeProofOfResidence: () => void;

  // Calculated values
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
}
