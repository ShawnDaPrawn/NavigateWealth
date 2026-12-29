/**
 * useProfileManager — Custom hook for all Profile page state and handlers.
 *
 * Extracts state management, data loading, save logic, and all entity CRUD
 * handlers from ProfilePage.tsx into a single hook, per Guidelines §6 / §4.1.
 *
 * Phase 4 refactor: entity CRUD boilerplate (7 types × ~7 handlers ≈ 600 lines)
 * replaced by useEntityCrud, a generic hook driven by the rules for each list
 * in shared/client-profile/profileEntries.ts, which the adviser's editor uses
 * too. The public API surface is unchanged — ProfilePage.tsx and all section
 * components require zero modifications.
 *
 * Bug fix: save handlers now properly gate edit-mode removal on validation
 * success. Previously, validation error toasts fired but the item still
 * exited edit mode.
 */

import {
  changedFields,
  loadedProfile,
  selfEmployedDetails,
  type SelfEmployedDetails,
} from './profileManager/profileData';
import { useProofOfResidenceUpload } from '@/hooks/useProofOfResidenceUpload';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createIdentityDocumentHandlers } from './profileManager/createIdentityDocumentHandlers';
import { createProofDocumentHandlers } from './profileManager/createProofDocumentHandlers';
import { createRiskAssessmentHandlers } from './profileManager/createRiskAssessmentHandlers';
import type { ProfileManagerState, UseProfileManagerInput } from './profileManager/types';
import type {
  ProfileData,
  BankAccount,
  FamilyMember,
  Asset,
  Liability,
  IdentityDocument,
  ChronicCondition,
  Employer,
  HandleInputChange,
} from '../types';
import { getInitialProfileData } from '../profileDefaults';
import {
  type EntryList,
  type OpenEntries,
  countryOfNewAddress,
  employersOccupationalDutiesError,
  entryProblem,
  hasNoMainFields,
  openEntryProblem,
  withoutUntouchedEntries,
  withPrimaryEmployer,
} from '../../../../shared/client-profile';
import {
  createBankAccount,
  createFamilyMember,
  createAsset,
  createLiability,
  createChronicCondition,
  createEmployer,
  calculateTotals,
} from '../profileHandlers';
import { useEntityCrud } from './useEntityCrud';
import { isSelfEmployed } from '../../../../shared/client-profile';
import { formatCurrency } from '../../../../utils/currencyFormatter';
import { deepSanitize } from '../../../../utils/sanitization';
import { logger } from '../../../../utils/logger';
import { getSession } from '../../../../utils/auth/authService';
import { api } from '../../../../utils/api/client';
import { toast } from 'sonner';
import { getUserErrorMessage, isAbortError } from '../../../../utils/errorUtils';

/** What useEntityCrud has to know about one list of the profile. */
const rulesOf = <L extends EntryList>(list: L) => ({
  arrayKey: list,
  validateItem: (entry: object) => entryProblem(list, entry),
  isItemEmpty: (entry: object) => hasNoMainFields(list, entry),
});

// ============================================================================
// Hook Implementation
// ============================================================================

export function useProfileManager({
  userEmail,
  userFirstName,
  userLastName,
  updateUser,
}: UseProfileManagerInput): ProfileManagerState {
  // ── Core state ──────────────────────────────────────────────────
  const [blankProfile] = useState(() =>
    getInitialProfileData(userEmail, userFirstName, userLastName),
  );
  const [profileData, setProfileData] = useState<ProfileData>(blankProfile);
  const [originalData, setOriginalData] = useState<ProfileData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  // A failed read must never turn the default form into a replacement profile.
  const [loadedOwnerId, setLoadedOwnerId] = useState<string>();
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryLoad = useCallback(() => {
    setInitialLoading(true);
    setLoadAttempt((n) => n + 1);
  }, []);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [assessmentStarted, setAssessmentStarted] = useState(false);

  // ── Self-employed and proof-of-residence edit mode ──────────────
  const [selfEmployedInEditMode, setSelfEmployedInEditMode] = useState(false);
  // What was open for editing, as it was when Edit was pressed (for Cancel).
  const selfEmployedBeforeEdit = useRef<SelfEmployedDetails | null>(null);
  const identityDocsBeforeEdit = useRef(new Map<string, IdentityDocument>());
  const [proofOfResidenceInEditMode, setProofOfResidenceInEditMode] = useState(false);
  const [identityDocsInEditMode, setIdentityDocsInEditMode] = useState<Set<string>>(new Set());
  const [identityDocToDelete, setIdentityDocToDelete] = useState<string | null>(null);

  // ── Delete confirmation for proof-of-bank & proof-of-residence ─
  const [proofOfBankToDelete, setProofOfBankToDelete] = useState<string | null>(null);
  const [proofOfResidenceToDelete, setProofOfResidenceToDelete] = useState(false);

  const { handleProofOfResidenceUpload, storeFile, uploading, cancelUpload } =
    useProofOfResidenceUpload(loadedOwnerId, (proof) => {
      setProfileData((prev) => ({ ...prev, ...proof }));
      setProofOfResidenceInEditMode(false);
      setSaveSuccess(false);
    });

  // ── Validation state ────────────────────────────────────────────
  const [incomeValidationError, setIncomeValidationError] = useState('');

  // ── handleInputChange ───────────────────────────────────────────
  const handleInputChange: HandleInputChange = useCallback((field, value) => {
    setProfileData((prev) => ({
      ...prev,
      ...countryOfNewAddress(prev, field, value),
      [field]: value,
    }));
    setSaveSuccess(false);
  }, []);

  // ══════════════════════════════════════════════════════════════════
  // Entity CRUD via generic useEntityCrud hook (Phase 4)
  //
  // Each call replaces ~70 lines of hand-written add / update / save /
  // edit / cancelEdit / confirmDelete / remove handlers + state.
  // ══════════════════════════════════════════════════════════════════

  const bankAccountCrud = useEntityCrud<BankAccount>(profileData.bankAccounts, setProfileData, {
    ...rulesOf('bankAccounts'),
    createItem: createBankAccount,
  });

  const familyMemberCrud = useEntityCrud<FamilyMember>(profileData.familyMembers, setProfileData, {
    ...rulesOf('familyMembers'),
    createItem: createFamilyMember,
  });

  const assetCrud = useEntityCrud<Asset>(profileData.assets, setProfileData, {
    ...rulesOf('assets'),
    createItem: createAsset,
  });

  const liabilityCrud = useEntityCrud<Liability>(profileData.liabilities, setProfileData, {
    ...rulesOf('liabilities'),
    createItem: createLiability,
  });

  const chronicConditionCrud = useEntityCrud<ChronicCondition>(
    profileData.chronicConditions,
    setProfileData,
    { ...rulesOf('chronicConditions'), createItem: createChronicCondition },
  );

  const employerCrud = useEntityCrud<Employer>(profileData.employers, setProfileData, {
    ...rulesOf('employers'),
    createItem: createEmployer,
  });

  const setPrimaryEmployer = useCallback((id: string) => {
    setProfileData((prev) => ({ ...prev, employers: withPrimaryEmployer(prev.employers, id) }));
  }, []);

  const openEntries: OpenEntries = useMemo(
    () => ({
      bankAccounts: bankAccountCrud.inEditMode,
      familyMembers: familyMemberCrud.inEditMode,
      assets: assetCrud.inEditMode,
      liabilities: liabilityCrud.inEditMode,
      chronicConditions: chronicConditionCrud.inEditMode,
      employers: employerCrud.inEditMode,
      identityDocuments: identityDocsInEditMode,
    }),
    [
      bankAccountCrud.inEditMode,
      familyMemberCrud.inEditMode,
      assetCrud.inEditMode,
      liabilityCrud.inEditMode,
      chronicConditionCrud.inEditMode,
      employerCrud.inEditMode,
      identityDocsInEditMode,
    ],
  );
  /** What gets compared and stored: a form that "Add" opened stays out until it is filled in. */
  const filledIn = useMemo(
    () => withoutUntouchedEntries(profileData, openEntries),
    [profileData, openEntries],
  );

  // ══════════════════════════════════════════════════════════════════
  // Data Loading
  // ══════════════════════════════════════════════════════════════════

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const loadProfileData = async () => {
      let ownerId: string | undefined;
      try {
        const session = await getSession();
        if (signal.aborted) return;

        if (!session?.access_token || !session?.user?.id) {
          if (!signal.aborted) setInitialLoading(false);
          return;
        }

        ownerId = session.user.id;
        const profileKey = `user_profile:${ownerId}:personal_info`;

        const result = await api.get<{ success: boolean; data: ProfileData }>(
          `/profile/personal-info?key=${encodeURIComponent(profileKey)}`,
        );

        if (!signal.aborted) {
          if (result.success && result.data) {
            const mergedData = loadedProfile(profileData, result.data);
            setProfileData(mergedData);
            setOriginalData(mergedData);
            setLoadedOwnerId(ownerId);
          }
        }
      } catch (error: unknown) {
        if (signal.aborted || isAbortError(error)) return;
        const isNotFound =
          error &&
          typeof error === 'object' &&
          'statusCode' in error &&
          (error as Record<string, unknown>).statusCode === 404;

        if (
          isNotFound &&
          ownerId &&
          error instanceof Error &&
          error.message === 'Profile not found'
        ) {
          // Only this endpoint's explicit missing-record response allows creation.
          setLoadedOwnerId(ownerId);
        } else {
          console.error('Failed to load profile data:', error);
        }
      } finally {
        if (!signal.aborted) {
          setInitialLoading(false);
        }
      }
    };

    loadProfileData();

    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAttempt]);

  const allQuestionsAnswered = useCallback(() => {
    const a = profileData.riskAssessment;
    return (
      a.question1 > 0 &&
      a.question2 > 0 &&
      a.question3 > 0 &&
      a.question4 > 0 &&
      a.question5 > 0 &&
      a.question6 > 0 &&
      a.question7 > 0 &&
      a.question8 > 0 &&
      a.question9 > 0 &&
      a.question10 > 0
    );
  }, [profileData.riskAssessment]);

  // ── Assessment completion check ─────────────────────────────────
  useEffect(() => {
    if (allQuestionsAnswered()) {
      setAssessmentStarted(true);
    }
  }, [profileData.riskAssessment, allQuestionsAnswered]);

  // ── Auto-enable self-employed edit mode if empty ────────────────
  useEffect(() => {
    if (
      isSelfEmployed(profileData.employmentStatus) &&
      !profileData.selfEmployedIndustry &&
      !profileData.selfEmployedDescription
    ) {
      setSelfEmployedInEditMode(true);
    }
  }, [
    profileData.employmentStatus,
    profileData.selfEmployedIndustry,
    profileData.selfEmployedDescription,
  ]);

  // ══════════════════════════════════════════════════════════════════
  // Save Handler
  // ══════════════════════════════════════════════════════════════════

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (uploading) return false;
    if (profileData.netIncome > profileData.grossIncome && profileData.grossIncome > 0) {
      setIncomeValidationError(
        `Net income (${formatCurrency(profileData.netIncome)}) cannot exceed gross income (${formatCurrency(profileData.grossIncome)}). Please correct this before saving.`,
      );
      return false;
    }

    const incomplete =
      employersOccupationalDutiesError(profileData.employers) ??
      openEntryProblem(profileData, openEntries);
    if (incomplete) {
      toast.error(incomplete);
      return false;
    }

    const finish = () => {
      toast.success('Profile saved successfully!');
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      return true;
    };

    setIsLoading(true);
    try {
      const session = await getSession();
      if (!session?.access_token || !session?.user?.id) {
        toast.error('Not authenticated. Please log in again.');
        return false;
      }

      const userId = session.user.id;
      if (loadedOwnerId !== userId) {
        toast.error('Please reload your profile before saving changes.');
        return false;
      }
      const profileKey = `user_profile:${userId}:personal_info`;

      const patchData = changedFields(filledIn, originalData);

      if (originalData && Object.keys(patchData).length === 0) {
        logger.debug('No top-level changes detected.');
        return finish();
      }

      const cleanPatchData = deepSanitize(patchData);

      const payloadString = JSON.stringify(cleanPatchData);
      const payloadSize = payloadString.length;
      logger.debug('Payload size', { payloadSizeBytes: payloadSize });

      if (payloadSize > 200000) {
        console.warn(
          'Large payload detected (>200KB). Proceeding with save, but this may impact performance.',
        );
      }

      if (Object.keys(cleanPatchData).length === 0) {
        logger.debug('Patch data empty after sanitization.');
        return finish();
      }

      // `merge`: this is a patch of the changed fields only. Without it the
      // server reads a patch of more than five fields as a whole record and
      // drops everything else.
      await api.post('/profile/personal-info', {
        key: profileKey,
        data: cleanPatchData,
        mode: 'merge',
      });

      // AuthContext also persists its updates. A document or address edit
      // must not send a second write with a stale copy of the client's name.
      if (['firstName', 'lastName', 'email'].some((key) => Object.hasOwn(cleanPatchData, key))) {
        updateUser({
          firstName: profileData.firstName,
          lastName: profileData.lastName,
          email: profileData.email,
        });
      }

      setOriginalData(filledIn);
      // An entry still open for editing now goes back to this on Cancel.
      for (const crud of [
        bankAccountCrud,
        familyMemberCrud,
        assetCrud,
        liabilityCrud,
        chronicConditionCrud,
        employerCrud,
      ]) {
        crud.markSaved(filledIn);
      }
      for (const doc of profileData.identityDocuments) {
        if (identityDocsBeforeEdit.current.has(doc.id)) {
          identityDocsBeforeEdit.current.set(doc.id, doc);
        }
      }
      if (selfEmployedBeforeEdit.current) {
        selfEmployedBeforeEdit.current = selfEmployedDetails(profileData);
      }

      return finish();
    } catch (error: unknown) {
      toast.error(`Failed to save: ${getUserErrorMessage(error)}`);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [
    profileData,
    openEntries,
    filledIn,
    originalData,
    updateUser,
    uploading,
    loadedOwnerId,
    bankAccountCrud,
    familyMemberCrud,
    assetCrud,
    liabilityCrud,
    chronicConditionCrud,
    employerCrud,
  ]);

  // ══════════════════════════════════════════════════════════════════
  // Bank-account-specific handlers (proof of bank upload)
  // Not covered by useEntityCrud — unique to BankAccount.
  // ══════════════════════════════════════════════════════════════════

  const {
    handleProofOfBankUpload,
    confirmDeleteProofOfBank,
    removeProofOfBank,
    saveSelfEmployed,
    cancelEditSelfEmployed,
    editSelfEmployed,
    editProofOfResidence,
    saveProofOfResidence,
    confirmDeleteProofOfResidence,
    removeProofOfResidence,
  } = createProofDocumentHandlers({
    profileData,
    setProfileData,
    setProofOfBankToDelete,
    setSelfEmployedInEditMode,
    setProofOfResidenceInEditMode,
    setProofOfResidenceToDelete,
    selfEmployedBeforeEdit,
    storeFile,
  });

  const { updateRiskQuestion, resetRiskAssessment } = createRiskAssessmentHandlers({
    setProfileData,
    setAssessmentStarted,
  });

  const {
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
  } = createIdentityDocumentHandlers({
    profileData,
    setProfileData,
    setIdentityDocToDelete,
    setIdentityDocsInEditMode,
    beforeEdit: identityDocsBeforeEdit.current,
    storeFile,
    cancelUpload,
  });
  // ══════════════════════════════════════════════════════════════════
  // Calculated Values (delegated to profileHandlers — §5.4 DRY)
  // ══════════════════════════════════════════════════════════════════

  const { totalAssets, totalLiabilities, netWorth } = calculateTotals(profileData);

  // ── isDirty check ───────────────────────────────────────────────
  // A client with no stored profile yet starts from the blank form.
  const lastSaved = originalData ?? blankProfile;
  const isDirty = useMemo(
    () => JSON.stringify(filledIn) !== JSON.stringify(lastSaved),
    [filledIn, lastSaved],
  );

  const handleDiscard = useCallback(() => {
    cancelUpload();
    setProfileData({ ...lastSaved });
    setSaveSuccess(false);
    setIncomeValidationError('');
    setSelfEmployedInEditMode(false);
    setProofOfResidenceInEditMode(false);
    setProofOfBankToDelete(null);
    setProofOfResidenceToDelete(false);
    setIdentityDocsInEditMode(new Set());
    identityDocsBeforeEdit.current.clear();
    selfEmployedBeforeEdit.current = null;
    bankAccountCrud.resetEditMode();
    familyMemberCrud.resetEditMode();
    assetCrud.resetEditMode();
    liabilityCrud.resetEditMode();
    chronicConditionCrud.resetEditMode();
    employerCrud.resetEditMode();
  }, [
    cancelUpload,
    lastSaved,
    bankAccountCrud,
    familyMemberCrud,
    assetCrud,
    liabilityCrud,
    chronicConditionCrud,
    employerCrud,
  ]);

  // ══════════════════════════════════════════════════════════════════
  // Return — public API unchanged from pre-refactor
  // ══════════════════════════════════════════════════════════════════

  return {
    // Core data
    profileData,
    setProfileData,
    handleInputChange,
    isLoading: isLoading || uploading,
    uploading,
    initialLoading,
    loadFailed: !initialLoading && loadedOwnerId === undefined,
    retryLoad,
    saveSuccess,
    setSaveSuccess,
    handleSave,
    handleDiscard,
    isDirty,

    // Income validation
    incomeValidationError,
    setIncomeValidationError,

    // Risk Assessment
    assessmentStarted,
    setAssessmentStarted,
    updateRiskQuestion,
    resetRiskAssessment,
    allQuestionsAnswered,

    // Bank Account CRUD (generic) + bank-specific handlers
    bankAccountsInEditMode: bankAccountCrud.inEditMode,
    bankAccountToDelete: bankAccountCrud.itemToDelete,
    setBankAccountToDelete: bankAccountCrud.setItemToDelete,
    proofOfBankToDelete,
    setProofOfBankToDelete,
    addBankAccount: bankAccountCrud.add,
    updateBankAccount: bankAccountCrud.update,
    saveBankAccount: bankAccountCrud.save,
    editBankAccount: bankAccountCrud.edit,
    cancelEditBankAccount: (id: string) => {
      cancelUpload(id);
      bankAccountCrud.cancelEdit(id);
    },
    confirmDeleteBankAccount: bankAccountCrud.confirmDelete,
    removeBankAccount: bankAccountCrud.remove,
    handleProofOfBankUpload,
    confirmDeleteProofOfBank,
    removeProofOfBank,

    // Family Member CRUD (generic)
    familyMembersInEditMode: familyMemberCrud.inEditMode,
    familyMemberToDelete: familyMemberCrud.itemToDelete,
    setFamilyMemberToDelete: familyMemberCrud.setItemToDelete,
    addFamilyMember: familyMemberCrud.add,
    updateFamilyMember: familyMemberCrud.update,
    saveFamilyMember: familyMemberCrud.save,
    editFamilyMember: familyMemberCrud.edit,
    cancelEditFamilyMember: familyMemberCrud.cancelEdit,
    confirmDeleteFamilyMember: familyMemberCrud.confirmDelete,
    removeFamilyMember: familyMemberCrud.remove,

    // Asset CRUD (generic)
    assetsInEditMode: assetCrud.inEditMode,
    assetToDelete: assetCrud.itemToDelete,
    setAssetToDelete: assetCrud.setItemToDelete,
    addAsset: assetCrud.add,
    updateAsset: assetCrud.update,
    saveAsset: assetCrud.save,
    editAsset: assetCrud.edit,
    cancelEditAsset: assetCrud.cancelEdit,
    confirmDeleteAsset: assetCrud.confirmDelete,
    removeAsset: assetCrud.remove,

    // Liability CRUD (generic)
    liabilitiesInEditMode: liabilityCrud.inEditMode,
    liabilityToDelete: liabilityCrud.itemToDelete,
    setLiabilityToDelete: liabilityCrud.setItemToDelete,
    addLiability: liabilityCrud.add,
    updateLiability: liabilityCrud.update,
    saveLiability: liabilityCrud.save,
    editLiability: liabilityCrud.edit,
    cancelEditLiability: liabilityCrud.cancelEdit,
    confirmDeleteLiability: liabilityCrud.confirmDelete,
    removeLiability: liabilityCrud.remove,

    // Chronic Condition CRUD (generic)
    chronicConditionsInEditMode: chronicConditionCrud.inEditMode,
    chronicConditionToDelete: chronicConditionCrud.itemToDelete,
    setChronicConditionToDelete: chronicConditionCrud.setItemToDelete,
    addChronicCondition: chronicConditionCrud.add,
    updateChronicCondition: chronicConditionCrud.update,
    saveChronicCondition: chronicConditionCrud.save,
    editChronicCondition: chronicConditionCrud.edit,
    cancelEditChronicCondition: chronicConditionCrud.cancelEdit,
    confirmDeleteChronicCondition: chronicConditionCrud.confirmDelete,
    removeChronicCondition: chronicConditionCrud.remove,

    // Employer CRUD (generic) + self-employed handlers
    employersInEditMode: employerCrud.inEditMode,
    employerToDelete: employerCrud.itemToDelete,
    setEmployerToDelete: employerCrud.setItemToDelete,
    selfEmployedInEditMode,
    addEmployer: employerCrud.add,
    updateEmployer: employerCrud.update,
    setPrimaryEmployer,
    saveEmployer: employerCrud.save,
    editEmployer: employerCrud.edit,
    cancelEditEmployer: employerCrud.cancelEdit,
    confirmDeleteEmployer: employerCrud.confirmDelete,
    removeEmployer: employerCrud.remove,
    editSelfEmployed,
    saveSelfEmployed,
    cancelEditSelfEmployed,

    // Identity Document CRUD (manual — type-dependent logic)
    identityDocsInEditMode,
    identityDocToDelete,
    setIdentityDocToDelete,
    hasDocumentType,
    addIdentityDocument,
    updateIdentityDocument,
    saveIdentityDocument,
    editIdentityDocument,
    cancelEditIdentityDocument,
    confirmDeleteIdentityDocument,
    removeIdentityDocument,
    handleDocumentUpload,
    getDocumentTypeLabel,
    getDocumentTypeIcon,

    // Proof of Residence
    proofOfResidenceInEditMode,
    proofOfResidenceToDelete,
    setProofOfResidenceToDelete,
    handleProofOfResidenceUpload,
    editProofOfResidence,
    saveProofOfResidence,
    confirmDeleteProofOfResidence,
    removeProofOfResidence,

    // Calculated values
    totalAssets,
    totalLiabilities,
    netWorth,
  };
}
