import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useProofOfResidenceUpload } from '@/hooks/useProofOfResidenceUpload';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { clientApi, getClientProfileQueryOptions } from '../api';
import { clientKeys } from './queryKeys';
import { Client, ProfileData } from '../types';
import { createIdentityDocumentHandlers } from './clientProfile/identityDocumentHandlers';
import { createProofOfResidenceHandlers } from './clientProfile/proofOfResidenceHandlers';
import { createEmployerHandlers } from './clientProfile/employerHandlers';
import { createChronicConditionHandlers } from './clientProfile/chronicConditionHandlers';
import { createFamilyMemberHandlers } from './clientProfile/familyMemberHandlers';
import { createBankAccountHandlers } from './clientProfile/bankAccountHandlers';
import { createRiskAssessmentHandlers } from './clientProfile/riskAssessmentHandlers';
import { createAssetHandlers } from './clientProfile/assetHandlers';
import { createLiabilityHandlers } from './clientProfile/liabilityHandlers';
import { initialProfile, extensionFieldsFrom } from './clientProfile/initialProfile';
import { createProfileSnapshot } from './clientProfile/profileSnapshot';
import { createEntryEdits } from './clientProfile/entryEdits';
import { employersOccupationalDutiesError } from '../../../../../shared/client-profile';
import {
  COMPLIANCE_DECLARATIONS_PROFILE_KEY,
  COMPLIANCE_REVIEW_PROFILE_KEY,
} from '../../../../../shared/compliance';

const COMPLIANCE_PROFILE_KEYS = [
  COMPLIANCE_DECLARATIONS_PROFILE_KEY,
  COMPLIANCE_REVIEW_PROFILE_KEY,
] as const;

/**
 * `profile` as the server is sent it: no legacy nested `personalInformation`,
 * and the compliance record as stored now (`storedNow`), which the Compliance
 * tab owns.
 */
function alignWithStored(
  profile: ProfileData,
  storedNow: Record<string, unknown>,
  baseline?: ProfileData,
): ProfileData {
  const { personalInformation: _legacyNestedRemoved, ...rest } = profile as ProfileData & {
    personalInformation?: unknown;
  };
  const record = rest as unknown as Record<string, unknown>;
  if (baseline) {
    // A client may have updated the same profile while the adviser was editing.
    // Take newer values for untouched fields. An upload is one edit even when
    // the replacement has the same filename or both uploaded flags are true.
    const proof = ['proofOfResidencePath', 'proofOfResidenceFileName', 'proofOfResidenceUploaded'];
    const edited = (key: string) =>
      createProfileSnapshot(record[key]) !==
      createProfileSnapshot(baseline[key as keyof ProfileData]);
    const proofChanged = proof.some(edited);
    for (const key of Object.keys(storedNow)) {
      if (!Object.hasOwn(record, key)) continue;
      if (proof.includes(key) ? !proofChanged : !edited(key)) record[key] = storedNow[key];
    }
  }
  for (const key of COMPLIANCE_PROFILE_KEYS) {
    if (key in storedNow) record[key] = storedNow[key];
    else delete record[key];
  }
  return record as unknown as ProfileData;
}

/** A profile's snapshot without the parts a save replaces from the server. */
function comparableSnapshot(profile: ProfileData): string {
  return createProfileSnapshot(alignWithStored(profile, {}));
}

export function useClientProfile(clientData: Client, onSave?: (data: ProfileData) => void) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [profileData, setProfileData] = useState<ProfileData>(() => initialProfile(clientData));
  // For whatever finishes after an await (the loader, a save, an upload) and
  // must see the profile as it is then, not as it was when it started.
  const profileDataRef = useRef(profileData);
  profileDataRef.current = profileData;
  const [edits] = useState(() => createEntryEdits(profileDataRef, setProfileData));

  /**
   * The profile as last loaded or saved: what "unsaved" is measured against,
   * and what Cancel restores.
   *
   * It is set in the same step as `profileData`, to the same value (`settle`),
   * except after a save made while the adviser kept editing: then it is what
   * the save stored, and the edits made since stay on screen as unsaved. Until
   * 2026-12 the two were set apart: a save waited for the client list to
   * reload and then recorded what it had sent, by which time the editor had
   * already reloaded the record in a slightly different shape. The two no
   * longer matched, so "You have unsaved changes" came back a few seconds
   * after every save and stayed.
   */
  const [baseline, setBaseline] = useState<ProfileData>(profileData);
  const settle = useCallback(
    (next: ProfileData) => {
      setProfileData(next);
      setBaseline(next);
      edits.goBackTo(next);
    },
    [edits],
  );

  /**
   * True only when the profile on screen differs from the baseline. Derived,
   * never set: a field changed and changed back, or a row added and removed,
   * is not a change (`createProfileSnapshot` says what is).
   */
  const baselineSnapshot = useMemo(() => createProfileSnapshot(baseline), [baseline]);
  const hasChanges = useMemo(
    () => createProfileSnapshot(profileData) !== baselineSnapshot,
    [profileData, baselineSnapshot],
  );
  const hasChangesRef = useRef(hasChanges);
  hasChangesRef.current = hasChanges;

  // Edit mode tracking states
  const [assetsInEditMode, setAssetsInEditMode] = useState<Set<string>>(new Set());
  const [liabilitiesInEditMode, setLiabilitiesInEditMode] = useState<Set<string>>(new Set());
  const [familyMembersInEditMode, setFamilyMembersInEditMode] = useState<Set<string>>(new Set());
  const [bankAccountsInEditMode, setBankAccountsInEditMode] = useState<Set<string>>(new Set());
  const [employersInEditMode, setEmployersInEditMode] = useState<Set<string>>(new Set());
  const [chronicConditionsInEditMode, setChronicConditionsInEditMode] = useState<Set<string>>(
    new Set(),
  );
  const [identityDocsInEditMode, setIdentityDocsInEditMode] = useState<Set<string>>(new Set());
  const [selfEmployedInEditMode, setSelfEmployedInEditMode] = useState(false);

  // Delete confirmation states
  const [assetToDelete, setAssetToDelete] = useState<string | null>(null);
  const [liabilityToDelete, setLiabilityToDelete] = useState<string | null>(null);
  const [bankAccountToDelete, setBankAccountToDelete] = useState<string | null>(null);
  const [familyMemberToDelete, setFamilyMemberToDelete] = useState<string | null>(null);
  const [chronicConditionToDelete, setChronicConditionToDelete] = useState<string | null>(null);
  const [employerToDelete, setEmployerToDelete] = useState<string | null>(null);
  const [identityDocToDelete, setIdentityDocToDelete] = useState<string | null>(null);
  const [proofOfResidenceToDelete, setProofOfResidenceToDelete] = useState(false);
  const [proofOfResidenceInEditMode, setProofOfResidenceInEditMode] = useState(false);
  const [proofOfBankToDelete, setProofOfBankToDelete] = useState<string | null>(null);
  const [assessmentStarted, setAssessmentStarted] = useState(false);

  // Validation state for income fields
  const [incomeValidationError, setIncomeValidationError] = useState('');

  // Check if all 10 questions have been answered
  const allQuestionsAnswered = useCallback(() => {
    const assessment = profileData.riskAssessment;
    return (
      assessment.question1 > 0 &&
      assessment.question2 > 0 &&
      assessment.question3 > 0 &&
      assessment.question4 > 0 &&
      assessment.question5 > 0 &&
      assessment.question6 > 0 &&
      assessment.question7 > 0 &&
      assessment.question8 > 0 &&
      assessment.question9 > 0 &&
      assessment.question10 > 0
    );
  }, [profileData.riskAssessment]);

  // Check if assessment has been completed (all questions answered)
  useEffect(() => {
    if (allQuestionsAnswered()) {
      setAssessmentStarted(true);
    }
  }, [profileData.riskAssessment, allQuestionsAnswered]);

  // Load the profile when the editor opens, and again whenever the client's
  // record changes behind it (the drawer refetches the record after any save).
  useEffect(() => {
    const loadClientProfile = async () => {
      if (!clientData) return;

      const userId = clientData.id;
      if (!userId) {
        console.error('No user ID found for client');
        return;
      }

      try {
        const profile = await queryClient.fetchQuery(getClientProfileQueryOptions(userId));
        setError(null);
        // Edits not saved yet win over a reload. Without this, a record that
        // changed behind the editor replaced what the adviser was typing.
        if (hasChangesRef.current) return;
        const prev = profileDataRef.current;
        if (!profile) {
          // No stored profile yet: what is on screen is the starting point.
          settle(prev);
          return;
        }
        const grossAnnual =
          profile.grossAnnualIncome ??
          (profile.grossMonthlyIncome || profile.grossIncome || 0) * 12;
        const netAnnual =
          profile.netAnnualIncome ?? (profile.netMonthlyIncome || profile.netIncome || 0) * 12;

        settle({
          ...prev,
          ...profile,
          grossAnnualIncome: grossAnnual,
          netAnnualIncome: netAnnual,
          // Ensure arrays are properly initialized
          identityDocuments: profile.identityDocuments || [],
          employers: profile.employers || [],
          chronicConditions: profile.chronicConditions || [],
          familyMembers: profile.familyMembers || [],
          bankAccounts: profile.bankAccounts || [],
          assets: profile.assets || [],
          liabilities: profile.liabilities || [],
          budgetExpenses: profile.budgetExpenses || [],
          // Ensure identity fields are not undefined/null
          idCountry: profile.idCountry || 'South Africa',
          idNumber: profile.idNumber || '',
          passportCountry: profile.passportCountry || '',
          passportNumber: profile.passportNumber || '',
          employmentCountry: profile.employmentCountry || '',
          workPermitNumber: profile.workPermitNumber || '',
          ...extensionFieldsFrom(profile),
        });
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error';
        setError(errorMessage);
        if (hasChangesRef.current) return;
        // Fallback to clientData
        const personalInfo = clientData.profile?.personalInformation;
        settle({
          ...profileDataRef.current,
          ...(personalInfo || {}),
          firstName: personalInfo?.firstName || clientData.firstName || '',
          lastName: personalInfo?.lastName || clientData.lastName || '',
          email: personalInfo?.email || clientData.email || '',
          bankAccounts: personalInfo?.bankAccounts || [],
          familyMembers: personalInfo?.familyMembers || [],
          assets: personalInfo?.assets || [],
          liabilities: personalInfo?.liabilities || [],
          chronicConditions: personalInfo?.chronicConditions || [],
          employers: personalInfo?.employers || [],
          identityDocuments: personalInfo?.identityDocuments || [],

          // Identity defaults for fallback
          idCountry: personalInfo?.idCountry || 'South Africa',
          idNumber: personalInfo?.idNumber || '',
          passportCountry: personalInfo?.passportCountry || '',
          passportNumber: personalInfo?.passportNumber || '',
          employmentCountry: personalInfo?.employmentCountry || '',
          workPermitNumber: personalInfo?.workPermitNumber || '',
          ...extensionFieldsFrom(personalInfo),
        });
      } finally {
        setLoading(false);
      }
    };

    loadClientProfile();
  }, [clientData, queryClient, settle]);

  const handleInputChange = (
    field: keyof ProfileData,
    value: string | number | boolean | unknown[],
  ) => {
    edits.keepField(field);
    const updates: Partial<ProfileData> = { [field]: value };

    // Auto-calculate annual income from monthly
    if (field === 'grossMonthlyIncome') {
      const monthly = typeof value === 'string' ? parseFloat(value) : Number(value);
      if (!isNaN(monthly)) {
        updates.grossAnnualIncome = monthly * 12;
        updates.grossIncome = monthly; // Sync with legacy field
      }
    }
    if (field === 'netMonthlyIncome') {
      const monthly = typeof value === 'string' ? parseFloat(value) : Number(value);
      if (!isNaN(monthly)) {
        updates.netAnnualIncome = monthly * 12;
        updates.netIncome = monthly; // Sync with legacy field
      }
    }

    setProfileData((prev) => ({ ...prev, ...updates }));
  };

  const { handleProofOfResidenceUpload, storeFile, unstoredFiles, uploading, cancelUpload } =
    useProofOfResidenceUpload(loading || error !== null ? undefined : clientData.id, (proof) => {
      setProfileData((prev) => ({ ...prev, ...proof }));
      setProofOfResidenceInEditMode(false);
    });

  /**
   * The save on its way, if one is. Saves never overlap: one asked for while
   * another runs waits for it, then sends what is on screen by then.
   */
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  // What the last save stored.
  const lastStoredRef = useRef<ProfileData | null>(null);

  /** Store `data`. On success the stored copy becomes the baseline. */
  const storeProfile = async (data: ProfileData): Promise<boolean> => {
    const dutiesError = employersOccupationalDutiesError(data.employers);
    if (dutiesError) {
      toast.error(dutiesError);
      return false;
    }
    try {
      setSaving(true);
      const userId = clientData.id;
      if (!userId) {
        toast.error('Client user ID not found');
        return false;
      }

      // Legacy KV rows may embed `personalInformation` alongside flat fields; saving both
      // can leave stale nested first/last names in KV that override root edits elsewhere.
      // The Compliance tab owns the compliance record and saves it on its own.
      // This editor sends the whole profile, so write back what is stored now,
      // never the copy loaded when this editor opened — otherwise a save here
      // would undo a compliance change made since.
      const current = await clientApi.fetchClientProfile(userId);
      const storedNow = (current?.data ?? {}) as unknown as Record<string, unknown>;
      const profilePayload = alignWithStored(data, storedNow, baseline);

      await clientApi.updateClientProfile(userId, profilePayload);
      queryClient.setQueryData(getClientProfileQueryOptions(userId).queryKey, profilePayload);
      lastStoredRef.current = profilePayload;
      setBaseline(profilePayload);
      // Anything edited while the save was on its way stays on screen, unsaved.
      // Replacing it with what was sent lost a second row saved meanwhile.
      setProfileData((onScreen) =>
        onScreen === data ? profilePayload : alignWithStored(onScreen, storedNow, baseline),
      );
      // The client list and the open profile's own record (header name, ID
      // number, email) follow in the background. The save is finished once the
      // server has it: waiting for the whole list here kept "Saving…" on
      // screen for as long as the list took to reload.
      void queryClient.invalidateQueries({ queryKey: clientKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: clientKeys.detail(userId) });

      toast.success('Profile updated successfully');
      if (onSave) onSave(profilePayload);
      return true;
    } catch (error) {
      toast.error(`Failed to save: ${error instanceof Error ? error.message : 'Unknown error'}`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const store = async (): Promise<boolean> => {
    if (uploading) return false;
    if (loading || error !== null) {
      toast.error('Please reload the client profile before saving changes.');
      return false;
    }
    const running = inFlightRef.current;
    if (running) {
      const stored = await running;
      // Pressed again while saving (a double click, or Save on a second row):
      // send again only if something changed since.
      const last = lastStoredRef.current;
      if (
        stored &&
        last &&
        comparableSnapshot(profileDataRef.current) === comparableSnapshot(last)
      ) {
        return true;
      }
      return store();
    }
    const run = storeProfile(profileDataRef.current).finally(() => {
      if (inFlightRef.current === run) inFlightRef.current = null;
    });
    inFlightRef.current = run;
    return run;
  };

  /**
   * "Save changes": everything on screen, entries still open included, so from
   * now on their Cancel goes back to what was stored. A row's own Save stores
   * the open ones too, but nobody said they were ready: there Cancel still
   * goes back to how they were before the edit.
   */
  const handleSave = async (): Promise<boolean> => {
    const stored = await store();
    if (stored && lastStoredRef.current) edits.goBackTo(lastStoredRef.current);
    return stored;
  };

  const handleDiscard = useCallback(() => {
    cancelUpload();
    edits.clear();
    setProfileData(baseline);
    setIncomeValidationError('');
    setAssetsInEditMode(new Set());
    setLiabilitiesInEditMode(new Set());
    setFamilyMembersInEditMode(new Set());
    setBankAccountsInEditMode(new Set());
    setEmployersInEditMode(new Set());
    setChronicConditionsInEditMode(new Set());
    setIdentityDocsInEditMode(new Set());
    setSelfEmployedInEditMode(false);
    setProofOfResidenceInEditMode(false);
    setAssetToDelete(null);
    setLiabilityToDelete(null);
    setBankAccountToDelete(null);
    setFamilyMemberToDelete(null);
    setChronicConditionToDelete(null);
    setEmployerToDelete(null);
    setIdentityDocToDelete(null);
    setProofOfResidenceToDelete(false);
    setProofOfBankToDelete(null);
  }, [baseline, cancelUpload, edits]);

  // ── Collection editors ─────────────────────────────────────────────
  // Each group is a plain factory over the state this hook owns; see
  // `clientProfile/` for why they are functions rather than hooks.
  const {
    hasDocumentType,
    addIdentityDocument,
    handleDocumentUpload,
    updateIdentityDocument,
    confirmDeleteIdentityDocument,
    removeIdentityDocument,
    saveIdentityDocument: closeIdentityDocument,
    cancelEditIdentityDocument,
    editIdentityDocument,
    getDocumentTypeLabel,
    getDocumentTypeIcon,
  } = createIdentityDocumentHandlers({
    cancelUpload,
    edits,
    profileData,
    setIdentityDocToDelete,
    setIdentityDocsInEditMode,
    setProfileData,
    storeFile,
  });

  const {
    editProofOfResidence,
    saveProofOfResidence: closeProofOfResidence,
    confirmDeleteProofOfResidence,
    removeProofOfResidence,
  } = createProofOfResidenceHandlers({
    setProfileData,
    setProofOfResidenceInEditMode,
    setProofOfResidenceToDelete,
  });

  const {
    addEmployer,
    confirmDeleteEmployer,
    removeEmployer,
    updateEmployer,
    setPrimaryEmployer,
    saveEmployer: closeEmployer,
    editEmployer,
    cancelEditEmployer,
    saveSelfEmployed: closeSelfEmployed,
    cancelEditSelfEmployed,
    editSelfEmployed,
  } = createEmployerHandlers({
    edits,
    employerToDelete,
    profileData,
    setEmployerToDelete,
    setEmployersInEditMode,
    setProfileData,
    setSelfEmployedInEditMode,
  });

  const {
    addChronicCondition,
    confirmDeleteChronicCondition,
    removeChronicCondition,
    updateChronicCondition,
    saveChronicCondition: closeChronicCondition,
    editChronicCondition,
    cancelEditChronicCondition,
  } = createChronicConditionHandlers({
    edits,
    chronicConditionToDelete,
    profileData,
    setChronicConditionToDelete,
    setChronicConditionsInEditMode,
    setProfileData,
  });

  const {
    addFamilyMember,
    confirmDeleteFamilyMember,
    removeFamilyMember,
    updateFamilyMember,
    saveFamilyMember: closeFamilyMember,
    editFamilyMember,
    cancelEditFamilyMember,
  } = createFamilyMemberHandlers({
    edits,
    familyMemberToDelete,
    profileData,
    setFamilyMemberToDelete,
    setFamilyMembersInEditMode,
    setProfileData,
  });

  const {
    addBankAccount,
    confirmDeleteBankAccount,
    removeBankAccount,
    updateBankAccount,
    saveBankAccount: closeBankAccount,
    editBankAccount,
    cancelEditBankAccount,
    handleProofOfBankUpload,
    confirmDeleteProofOfBank,
    removeProofOfBank,
  } = createBankAccountHandlers({
    cancelUpload,
    edits,
    bankAccountToDelete,
    profileData,
    proofOfBankToDelete,
    setBankAccountToDelete,
    setBankAccountsInEditMode,
    setProfileData,
    setProofOfBankToDelete,
    storeFile,
  });

  const { updateRiskQuestion, resetRiskAssessment } = createRiskAssessmentHandlers({
    setAssessmentStarted,
    setProfileData,
  });

  const {
    addAsset,
    confirmDeleteAsset,
    removeAsset,
    updateAsset,
    saveAsset: closeAsset,
    editAsset,
    cancelEditAsset,
  } = createAssetHandlers({
    edits,
    assetToDelete,
    profileData,
    setAssetToDelete,
    setAssetsInEditMode,
    setProfileData,
  });

  const {
    addLiability,
    confirmDeleteLiability,
    removeLiability,
    updateLiability,
    saveLiability: closeLiability,
    editLiability,
    cancelEditLiability,
  } = createLiabilityHandlers({
    edits,
    liabilityToDelete,
    profileData,
    setLiabilitiesInEditMode,
    setLiabilityToDelete,
    setProfileData,
  });

  /**
   * A row's "Save" (a bank account, an employer, a document, ...) stores the
   * profile. Until 2026-12 it only closed the row, and nothing reached the
   * server until "Save changes" at the bottom of the section: an adviser who
   * pressed "Save" was then told the profile had unsaved changes.
   *
   * The row closes only when it is complete (each `close*` checks and says
   * what is missing). The whole profile is then stored, as "Save changes"
   * would, so a row and anything else edited with it are saved together. A row
   * opened and closed without a change sends nothing. If the store fails, the
   * change stays on screen with "You have unsaved changes".
   */
  const storeAfter =
    <A extends unknown[]>(closeRow: (...args: A) => boolean) =>
    async (...args: A): Promise<boolean> => {
      if (uploading) {
        toast.error('A file is still uploading. Save again when it has finished.');
        return false;
      }
      if (!closeRow(...args)) return false;
      if (!hasChanges) return true;
      return store();
    };
  const saveIdentityDocument = storeAfter(closeIdentityDocument);
  const saveProofOfResidence = storeAfter(closeProofOfResidence);
  const saveEmployer = storeAfter(closeEmployer);
  const saveSelfEmployed = storeAfter(closeSelfEmployed);
  const saveChronicCondition = storeAfter(closeChronicCondition);
  const saveFamilyMember = storeAfter(closeFamilyMember);
  const saveBankAccount = storeAfter(closeBankAccount);
  const saveAsset = storeAfter(closeAsset);
  const saveLiability = storeAfter(closeLiability);

  return {
    state: {
      profileData,
      loading,
      error,
      saving: saving || uploading,
      unstoredFiles,
      hasChanges,
      assetsInEditMode,
      liabilitiesInEditMode,
      familyMembersInEditMode,
      bankAccountsInEditMode,
      employersInEditMode,
      chronicConditionsInEditMode,
      identityDocsInEditMode,
      selfEmployedInEditMode,
      proofOfResidenceInEditMode,
      assetToDelete,
      liabilityToDelete,
      bankAccountToDelete,
      familyMemberToDelete,
      chronicConditionToDelete,
      employerToDelete,
      identityDocToDelete,
      proofOfResidenceToDelete,
      proofOfBankToDelete,
      assessmentStarted,
      incomeValidationError,
    },
    actions: {
      setProfileData,
      handleInputChange,
      handleSave,
      handleDiscard,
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
      hasDocumentType,
      handleProofOfResidenceUpload,
      editProofOfResidence,
      saveProofOfResidence,
      confirmDeleteProofOfResidence,
      removeProofOfResidence,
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
      addChronicCondition,
      confirmDeleteChronicCondition,
      removeChronicCondition,
      updateChronicCondition,
      saveChronicCondition,
      editChronicCondition,
      cancelEditChronicCondition,
      addFamilyMember,
      confirmDeleteFamilyMember,
      removeFamilyMember,
      updateFamilyMember,
      saveFamilyMember,
      editFamilyMember,
      cancelEditFamilyMember,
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
      setBankAccountToDelete,
      setProofOfBankToDelete,
      updateRiskQuestion,
      resetRiskAssessment,
      setAssessmentStarted,
      allQuestionsAnswered,
      addAsset,
      confirmDeleteAsset,
      removeAsset,
      updateAsset,
      saveAsset,
      editAsset,
      cancelEditAsset,
      addLiability,
      confirmDeleteLiability,
      removeLiability,
      updateLiability,
      saveLiability,
      editLiability,
      cancelEditLiability,
      setAssetToDelete,
      setLiabilityToDelete,
      setIncomeValidationError,
      setFamilyMemberToDelete,
      setEmployerToDelete,
      setChronicConditionToDelete,
      setIdentityDocToDelete,
      setProofOfResidenceToDelete,
    },
  };
}
