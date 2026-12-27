import { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { BudgetPlan } from '../portal/budget/BudgetPlan';

// Profile hook (Guidelines §6 — all state and handlers in a single hook)
import { useProfileManager } from './profile/hooks/useProfileManager';
import { usePortfolioSummary } from './portfolio/hooks';
import { derivePolicyAssetsFromProductHoldings } from '../../utils/derivedPolicyAssets';
import { ComplianceDeclarationsCard, PlanningSection } from '../shared/client-profile';
import { applicationHints } from '../../shared/client-profile';
import { legacyConsentEvidence } from '../../shared/compliance';

// Section components (Guidelines §4.1 — decomposed presentation)
import {
  PersonalInfoSection,
  ContactDetailsSection,
  IdentitySection,
  AddressSection,
  EmploymentSection,
  HealthSection,
  FamilySection,
  BankingSection,
  AssetsLiabilitiesSection,
  RiskProfileSection,
} from './profile/sections';

// UI primitives — only those needed for the page shell
import { BrandPageLoader } from '../ui/brand-loader';
import { UnsavedChangesDialog, useUnsavedChangesGuard } from '../shared/unsaved-changes';
import { Save, CheckCircle, Activity, AlertTriangle, ChevronLeft } from 'lucide-react';
import { ProfileNav } from '../portal/profile/ProfileNav';
import { BTN_P, BTN_S, CARD, H1, H2, LEDE, META, PAGE, PILL } from '../portal/ui/nw';
import {
  profileSectionFromTab,
  profileSectionHint,
  profileSectionLabel,
  type ProfileSectionId,
} from '../portal/profile/profileSections';

const HINTED: ProfileSectionId[] = ['family', 'banking', 'budgeting', 'risk'];

// ============================================================================
// Component
// ============================================================================

export function ProfilePage() {
  const { user, updateUser } = useAuth();
  if (!user?.id) return null;

  // A sign-in from another tab can change accounts without leaving this route.
  // Keep drafts and pending uploads scoped to the account that opened the form.
  return <AccountProfile key={user.id} user={user} updateUser={updateUser} />;
}

function AccountProfile({
  user,
  updateUser,
}: Pick<ReturnType<typeof useAuth>, 'user' | 'updateUser'>) {
  const location = useLocation();
  const tabSection = profileSectionFromTab(new URLSearchParams(location.search).get('tab'));
  const [activeSection, setActiveSection] = useState<ProfileSectionId>(tabSection ?? 'personal');
  // On a phone the section list is the page until a section is chosen.
  const [phoneList, setPhoneList] = useState(tabSection === null);

  // All profile state and handlers via custom hook (Guidelines §6)
  const pm = useProfileManager({
    userEmail: user?.email,
    userFirstName: user?.firstName,
    userLastName: user?.lastName,
    updateUser,
  });
  const portfolioSummaryQuery = usePortfolioSummary(user?.id);
  const linkedPolicyAssets = useMemo(
    () => derivePolicyAssetsFromProductHoldings(portfolioSummaryQuery.data?.productHoldings || []),
    [portfolioSummaryQuery.data?.productHoldings],
  );
  const linkedPolicyAssetsError =
    portfolioSummaryQuery.error instanceof Error ? portfolioSummaryQuery.error.message : null;

  // What the application and first-sign-in terms recorded, for the new
  // Planning and Compliance sections (the server returns these keys on the
  // record; ProfileData does not type them).
  const storedRecord = pm.profileData as unknown as Record<string, unknown>;
  const fromApplication = applicationHints(storedRecord);

  // Handle URL parameters to open specific tab
  useEffect(() => {
    const tab = profileSectionFromTab(new URLSearchParams(location.search).get('tab'));
    if (tab) {
      setActiveSection(tab);
      setPhoneList(false);
    }
  }, [location]);

  const unsavedChangesGuard = useUnsavedChangesGuard({
    isDirty: pm.isDirty,
    onSave: pm.handleSave,
    onDiscard: pm.handleDiscard,
    message: 'You have unsaved changes to your profile. Would you like to save before leaving?',
  });

  const handleSectionChange = useCallback(
    (sectionId: ProfileSectionId) => {
      if (sectionId === activeSection) {
        setPhoneList(false);
        return;
      }
      unsavedChangesGuard.tryAction(() => {
        setActiveSection(sectionId);
        setPhoneList(false);
      });
    },
    [activeSection, unsavedChangesGuard],
  );

  const policyExpenses = portfolioSummaryQuery.data?.policyBudgetExpenses;
  const hints = useMemo(
    () =>
      Object.fromEntries(
        HINTED.map((id) => [id, profileSectionHint(id, pm.profileData, policyExpenses)]),
      ),
    [pm.profileData, policyExpenses],
  );

  // ========================================================================
  // Render
  // ========================================================================

  if (pm.initialLoading) {
    return <BrandPageLoader title="Loading your profile" />;
  }

  if (pm.loadFailed) {
    return (
      <div className={PAGE}>
        <section role="alert" className={`${CARD} flex flex-col items-start gap-3 p-5 sm:p-6`}>
          <h1 className={H2}>Your profile could not be loaded</h1>
          <p className={META}>
            We could not reach your details just now, so no form is shown rather than an empty one.
            Nothing on your profile has changed. Try again in a moment.
          </p>
          <button type="button" className={BTN_S} onClick={pm.retryLoad}>
            Try again
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="min-h-full">
      <div className={PAGE}>
        <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className={H1}>Profile</h1>
            <p className={LEDE}>What we know about you. Your plan is only as accurate as this.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {pm.isDirty && (
              <div className={PILL.warn}>
                <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
                Unsaved changes
              </div>
            )}
            {pm.saveSuccess && (
              <div role="status" className={PILL.ok}>
                <CheckCircle aria-hidden="true" className="h-3.5 w-3.5" />
                Saved
              </div>
            )}
            <button type="button" onClick={pm.handleSave} disabled={pm.isLoading} className={BTN_P}>
              {pm.isLoading ? (
                <>
                  <Activity aria-hidden="true" className="h-4 w-4 animate-spin" />
                  {pm.uploading ? 'Uploading' : 'Saving'}
                </>
              ) : (
                <>
                  <Save aria-hidden="true" className="h-4 w-4" />
                  Save changes
                </>
              )}
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <div className={`${phoneList ? '' : 'hidden'} lg:block`}>
            <div className="lg:sticky lg:top-6">
              <ProfileNav active={activeSection} hints={hints} onSelect={handleSectionChange} />
            </div>
          </div>

          <div className={`${phoneList ? 'hidden' : ''} min-w-0 space-y-6 lg:block`}>
            <button
              type="button"
              onClick={() => setPhoneList(true)}
              aria-label="Back to all of your profile"
              className="-ml-2 inline-flex min-h-[44px] items-center gap-1 rounded px-2 text-[14px] font-semibold text-[#6d28d9] hover:bg-[#f4f1fb] lg:hidden"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
              Profile
            </button>
            <h2 className="sr-only lg:hidden">{profileSectionLabel(activeSection)}</h2>
            {activeSection === 'personal' && (
              <PersonalInfoSection
                profileData={pm.profileData}
                handleInputChange={pm.handleInputChange}
                incomeValidationError={pm.incomeValidationError}
                setIncomeValidationError={pm.setIncomeValidationError}
                setProfileData={pm.setProfileData}
                setSaveSuccess={pm.setSaveSuccess}
              />
            )}

            {activeSection === 'contact' && (
              <ContactDetailsSection
                profileData={pm.profileData}
                handleInputChange={pm.handleInputChange}
              />
            )}

            {activeSection === 'identity' && (
              <IdentitySection
                profileData={pm.profileData}
                identityDocsInEditMode={pm.identityDocsInEditMode}
                identityDocToDelete={pm.identityDocToDelete}
                setIdentityDocToDelete={pm.setIdentityDocToDelete}
                hasDocumentType={pm.hasDocumentType}
                addIdentityDocument={pm.addIdentityDocument}
                updateIdentityDocument={pm.updateIdentityDocument}
                saveIdentityDocument={pm.saveIdentityDocument}
                editIdentityDocument={pm.editIdentityDocument}
                cancelEditIdentityDocument={pm.cancelEditIdentityDocument}
                confirmDeleteIdentityDocument={pm.confirmDeleteIdentityDocument}
                removeIdentityDocument={pm.removeIdentityDocument}
                handleDocumentUpload={pm.handleDocumentUpload}
                uploading={pm.uploading}
                getDocumentTypeLabel={pm.getDocumentTypeLabel}
                getDocumentTypeIcon={
                  pm.getDocumentTypeIcon as unknown as (
                    type: 'passport' | 'national-id' | 'drivers-license',
                  ) => { icon: React.ComponentType<{ className?: string }>; color: string }
                }
              />
            )}

            {activeSection === 'address' && (
              <AddressSection
                profileData={pm.profileData}
                handleInputChange={pm.handleInputChange}
                proofOfResidenceInEditMode={pm.proofOfResidenceInEditMode}
                proofOfResidenceToDelete={pm.proofOfResidenceToDelete}
                setProofOfResidenceToDelete={pm.setProofOfResidenceToDelete}
                handleProofOfResidenceUpload={pm.handleProofOfResidenceUpload}
                editProofOfResidence={pm.editProofOfResidence}
                saveProofOfResidence={pm.saveProofOfResidence}
                confirmDeleteProofOfResidence={pm.confirmDeleteProofOfResidence}
                removeProofOfResidence={pm.removeProofOfResidence}
              />
            )}

            {activeSection === 'employment' && (
              <EmploymentSection
                profileData={pm.profileData}
                handleInputChange={pm.handleInputChange}
                employersInEditMode={pm.employersInEditMode}
                employerToDelete={pm.employerToDelete}
                setEmployerToDelete={pm.setEmployerToDelete}
                addEmployer={pm.addEmployer}
                updateEmployer={pm.updateEmployer}
                setPrimaryEmployer={pm.setPrimaryEmployer}
                saveEmployer={pm.saveEmployer}
                editEmployer={pm.editEmployer}
                cancelEditEmployer={pm.cancelEditEmployer}
                confirmDeleteEmployer={pm.confirmDeleteEmployer}
                removeEmployer={pm.removeEmployer}
                selfEmployedInEditMode={pm.selfEmployedInEditMode}
                editSelfEmployed={pm.editSelfEmployed}
                saveSelfEmployed={pm.saveSelfEmployed}
                cancelEditSelfEmployed={pm.cancelEditSelfEmployed}
              />
            )}

            {activeSection === 'health' && (
              <HealthSection
                profileData={pm.profileData}
                handleInputChange={pm.handleInputChange}
                chronicConditionsInEditMode={pm.chronicConditionsInEditMode}
                chronicConditionToDelete={pm.chronicConditionToDelete}
                setChronicConditionToDelete={pm.setChronicConditionToDelete}
                addChronicCondition={pm.addChronicCondition}
                updateChronicCondition={pm.updateChronicCondition}
                saveChronicCondition={pm.saveChronicCondition}
                editChronicCondition={pm.editChronicCondition}
                cancelEditChronicCondition={pm.cancelEditChronicCondition}
                confirmDeleteChronicCondition={pm.confirmDeleteChronicCondition}
                removeChronicCondition={pm.removeChronicCondition}
              />
            )}

            {activeSection === 'family' && (
              <FamilySection
                profileData={pm.profileData}
                familyMembersInEditMode={pm.familyMembersInEditMode}
                familyMemberToDelete={pm.familyMemberToDelete}
                setFamilyMemberToDelete={pm.setFamilyMemberToDelete}
                addFamilyMember={pm.addFamilyMember}
                updateFamilyMember={pm.updateFamilyMember}
                saveFamilyMember={pm.saveFamilyMember}
                editFamilyMember={pm.editFamilyMember}
                cancelEditFamilyMember={pm.cancelEditFamilyMember}
                confirmDeleteFamilyMember={pm.confirmDeleteFamilyMember}
                removeFamilyMember={pm.removeFamilyMember}
              />
            )}

            {activeSection === 'banking' && (
              <BankingSection
                profileData={pm.profileData}
                bankAccountsInEditMode={pm.bankAccountsInEditMode}
                bankAccountToDelete={pm.bankAccountToDelete}
                setBankAccountToDelete={pm.setBankAccountToDelete}
                proofOfBankToDelete={pm.proofOfBankToDelete}
                setProofOfBankToDelete={pm.setProofOfBankToDelete}
                addBankAccount={pm.addBankAccount}
                updateBankAccount={pm.updateBankAccount}
                saveBankAccount={pm.saveBankAccount}
                editBankAccount={pm.editBankAccount}
                cancelEditBankAccount={pm.cancelEditBankAccount}
                confirmDeleteBankAccount={pm.confirmDeleteBankAccount}
                removeBankAccount={pm.removeBankAccount}
                handleProofOfBankUpload={pm.handleProofOfBankUpload}
                uploading={pm.uploading}
                confirmDeleteProofOfBank={pm.confirmDeleteProofOfBank}
                removeProofOfBank={pm.removeProofOfBank}
              />
            )}

            {activeSection === 'assets' && (
              <AssetsLiabilitiesSection
                profileData={pm.profileData}
                derivedPolicyAssets={linkedPolicyAssets}
                linkedPolicyAssetsLoading={portfolioSummaryQuery.isLoading}
                linkedPolicyAssetsError={linkedPolicyAssetsError}
                assetsInEditMode={pm.assetsInEditMode}
                liabilitiesInEditMode={pm.liabilitiesInEditMode}
                assetToDelete={pm.assetToDelete}
                setAssetToDelete={pm.setAssetToDelete}
                liabilityToDelete={pm.liabilityToDelete}
                setLiabilityToDelete={pm.setLiabilityToDelete}
                addAsset={pm.addAsset}
                updateAsset={pm.updateAsset}
                saveAsset={pm.saveAsset}
                editAsset={pm.editAsset}
                cancelEditAsset={pm.cancelEditAsset}
                confirmDeleteAsset={pm.confirmDeleteAsset}
                removeAsset={pm.removeAsset}
                addLiability={pm.addLiability}
                updateLiability={pm.updateLiability}
                saveLiability={pm.saveLiability}
                editLiability={pm.editLiability}
                cancelEditLiability={pm.cancelEditLiability}
                confirmDeleteLiability={pm.confirmDeleteLiability}
                removeLiability={pm.removeLiability}
                totalAssets={pm.totalAssets}
                totalLiabilities={pm.totalLiabilities}
                netWorth={pm.netWorth}
              />
            )}

            {activeSection === 'compliance' && (
              <ComplianceDeclarationsCard
                value={pm.profileData.complianceDeclarations}
                onChange={(next) => pm.handleInputChange('complianceDeclarations', next)}
                audience="client"
                legacyConsent={legacyConsentEvidence(storedRecord)}
                applicationSaysSaTaxResident={fromApplication.saTaxResident}
                saTaxNumber={pm.profileData.taxNumber}
              />
            )}

            {activeSection === 'planning' && (
              <PlanningSection
                planning={pm.profileData.planningProfile}
                onPlanningChange={(next) => pm.handleInputChange('planningProfile', next)}
                audience="client"
                dateOfBirth={pm.profileData.dateOfBirth}
                monthlyIncome={pm.profileData.netIncome}
                applicationGoals={fromApplication.goals}
              />
            )}

            {activeSection === 'risk' && (
              <RiskProfileSection
                profileData={pm.profileData}
                assessmentStarted={pm.assessmentStarted}
                setAssessmentStarted={pm.setAssessmentStarted}
                updateRiskQuestion={pm.updateRiskQuestion}
                resetRiskAssessment={pm.resetRiskAssessment}
                allQuestionsAnswered={pm.allQuestionsAnswered}
              />
            )}

            {activeSection === 'budgeting' && (
              <BudgetPlan
                netIncome={pm.profileData.netIncome}
                onEditIncome={() => handleSectionChange('personal')}
                policyExpenses={policyExpenses}
                profileData={pm.profileData}
                handleInputChange={pm.handleInputChange}
              />
            )}
          </div>
        </div>
      </div>

      <UnsavedChangesDialog {...unsavedChangesGuard.dialogProps} />
    </div>
  );
}

export default ProfilePage;
