/**
 * Utility Functions for Application Management
 * Shared helper functions to reduce code duplication
 */

import { answerList } from '../../../shared/client-profile/answerList.ts';
import { incomeFromApplication } from '../../../shared/client-profile/income.ts';
import { hasEmployer, hasPartner } from '../../../shared/client-profile/profileAnswers.ts';
import type {
  ApplicationData,
  BackendApplicationStatus,
  AdminApprovalNotificationData,
} from './types.ts';

// ============================================================================
// Validation Functions
// ============================================================================

/**
 * Check if application can be approved (must be in submitted, pending, or invited status)
 */
export function canApproveApplication(status: BackendApplicationStatus): boolean {
  return (
    status === 'submitted' ||
    status === 'pending' ||
    status === 'invited' ||
    status === 'draft' ||
    status === 'in_progress'
  );
}

/**
 * Check if application can be declined (must be in submitted, pending, or invited status)
 */
export function canDeclineApplication(status: BackendApplicationStatus): boolean {
  return (
    status === 'submitted' ||
    status === 'pending' ||
    status === 'invited' ||
    status === 'draft' ||
    status === 'in_progress'
  );
}

// ============================================================================
// User Metadata Functions
// ============================================================================

/**
 * Build user metadata update for approval
 */
export function buildApprovalMetadata(appData: ApplicationData) {
  return {
    accountStatus: 'approved',
    firstName: appData.firstName,
    lastName: appData.lastName,
    preferredName: appData.preferredName || '',
  };
}

/**
 * Build user metadata update for decline
 */
export function buildDeclineMetadata(appData: ApplicationData) {
  return {
    accountStatus: 'declined',
    firstName: appData.firstName,
    lastName: appData.lastName,
  };
}

// ============================================================================
// Client Profile Mapping Functions
// ============================================================================

/**
 * Build initial client profile from application data.
 * Maps application form fields to the ProfileData structure used by
 * the admin client profile viewer (user_profile:{userId}:personal_info).
 *
 * This ensures that when an application is approved, the client's profile
 * is pre-populated with all data they provided during onboarding —
 * so the admin doesn't have to re-enter it.
 *
 * An entry of a list has the same id every time, so that one shown in the
 * client's file before the approval (`client-file-repository.ts`) is still the
 * same entry when it is saved from there, corrected, or added by the approval.
 */
export function buildClientProfileFromApplication(
  appData: ApplicationData,
): Record<string, unknown> {
  // Build employers array from application employment data
  const employers: Array<{ id: string; jobTitle: string; employerName: string; industry: string }> =
    [];
  if (hasEmployer(appData.employmentStatus) && (appData.jobTitle || appData.employerName)) {
    employers.push({
      id: 'application-employer',
      jobTitle: appData.jobTitle || '',
      employerName: appData.employerName || '',
      industry: appData.industry || '',
    });
  }

  // Build identity documents array from application ID data
  const identityDocuments: Array<{
    id: string;
    type: 'national-id' | 'passport';
    number: string;
    countryOfIssue: string;
    expiryDate: string;
    isVerified: boolean;
  }> = [];
  if (appData.idType && appData.idNumber) {
    identityDocuments.push({
      id: 'application-id-document',
      type: appData.idType === 'sa_id' ? 'national-id' : 'passport',
      number: appData.idNumber,
      countryOfIssue: appData.idType === 'sa_id' ? 'South Africa' : appData.nationality || '',
      expiryDate: '',
      isVerified: false,
    });
  }

  // Build family members from spouse data
  const familyMembers: Array<Record<string, unknown>> = [];
  if (hasPartner(appData.maritalStatus) && appData.spouseFirstName) {
    familyMembers.push({
      id: 'application-spouse',
      fullName: `${appData.spouseFirstName} ${appData.spouseLastName || ''}`.trim(),
      relationship: 'spouse',
      dateOfBirth: appData.spouseDateOfBirth || '',
      gender: '',
      idPassportNumber: '',
      isFinanciallyDependent: false,
      isIncludedInEstatePlanning: true,
      shareProfileInformation: false,
      shareEmail: '',
      notes: appData.spouseEmployed ? `Employment: ${appData.spouseEmployed}` : '',
    });
  }

  // An import names South Africa also for a client whose address nobody gave.
  const hasAddress = [
    appData.residentialAddressLine1,
    appData.residentialAddressLine2,
    appData.residentialSuburb,
    appData.residentialCity,
    appData.residentialProvince,
    appData.residentialPostalCode,
  ].some(Boolean);
  const saId = appData.idType === 'sa_id' ? appData.idNumber : '';
  const passport = appData.idType === 'passport' ? appData.idNumber : '';

  return {
    // Personal details
    title: appData.title || '',
    firstName: appData.firstName || '',
    middleName: appData.middleName || '',
    lastName: appData.lastName || '',
    preferredName: appData.preferredName || '',
    dateOfBirth: appData.dateOfBirth || '',
    gender: appData.gender || '',
    nationality: appData.nationality || '',
    taxNumber: appData.taxNumber || '',
    maritalStatus: appData.maritalStatus || '',
    maritalRegime: appData.maritalRegime || '',

    // Identity
    idNumber: saId,
    idCountry: saId ? 'South Africa' : '',
    passportNumber: passport,
    passportCountry: passport ? appData.nationality || '' : '',
    identityDocuments,

    // Contact
    email: appData.emailAddress || '',
    secondaryEmail: appData.alternativeEmail || '',
    phoneNumber: appData.cellphoneNumber || '',
    alternativePhone: appData.alternativeCellphone || '',
    preferredContactMethod: appData.preferredContactMethod || '',

    // Address
    residentialAddressLine1: appData.residentialAddressLine1 || '',
    residentialAddressLine2: appData.residentialAddressLine2 || '',
    residentialSuburb: appData.residentialSuburb || '',
    residentialCity: appData.residentialCity || '',
    residentialProvince: appData.residentialProvince || '',
    residentialPostalCode: appData.residentialPostalCode || '',
    residentialCountry: (hasAddress && appData.residentialCountry) || '',

    // Employment
    employmentStatus: appData.employmentStatus || '',
    employers,
    selfEmployedCompanyName: appData.selfEmployedCompanyName || '',
    selfEmployedIndustry: appData.selfEmployedIndustry || '',
    selfEmployedDescription: appData.selfEmployedDescription || '',

    // Income (0 unless an import gave the amount: the application asks for a range)
    ...incomeFromApplication(appData.grossMonthlyIncome),
    netIncome: 0,
    netMonthlyIncome: 0,
    netAnnualIncome: 0,

    // Family
    familyMembers,

    // Empty defaults for sections not captured in application
    bankAccounts: [],
    assets: [],
    liabilities: [],
    chronicConditions: [],
    additionalIncomeSources: [],
    emergencyContactName: '',
    emergencyContactRelationship: '',
    emergencyContactPhone: '',
    emergencyContactEmail: '',
    workAddressLine1: '',
    workAddressLine2: '',
    workSuburb: '',
    workCity: '',
    workProvince: '',
    workPostalCode: '',
    workCountry: '',
    employmentCountry: '',
    workPermitNumber: '',
    proofOfResidenceUploaded: false,
    height: 0,
    heightUnit: 'cm',
    weight: 0,
    weightUnit: 'kg',
    bloodType: '',
    // Smoking and health conditions are left out: the application does not ask.
    riskAssessment: {
      question1: 0,
      question2: 0,
      question3: 0,
      question4: 0,
      question5: 0,
      question6: 0,
      question7: 0,
      question8: 0,
      question9: 0,
      question10: 0,
      totalScore: 0,
      riskCategory: '',
      dateCompleted: '',
      canRetake: true,
    },

    _applicationMeta: applicationMeta(appData),
  };
}

/**
 * What somebody asked for and agreed to on their application, as an approval
 * notes it on the profile (`_applicationMeta`).
 */
export function applicationMeta(appData: Partial<ApplicationData>): Record<string, unknown> {
  return {
    isSATaxResident: appData.isSATaxResident,
    numberOfDependants: appData.numberOfDependants || '',
    grossMonthlyIncomeRange: appData.grossMonthlyIncome || '',
    monthlyExpensesRange: appData.monthlyExpensesEstimate || '',
    servicesRequested: answerList(appData.accountReasons),
    urgency: appData.urgency || '',
    existingProducts: answerList(appData.existingProducts),
    financialGoals: appData.financialGoals || '',
    bestTimeToContact: appData.bestTimeToContact || '',
    whatsappNumber: appData.whatsappNumber || '',
    popiaConsent: appData.popiaConsent || false,
    faisAcknowledged: appData.faisAcknowledged || false,
    electronicCommunicationConsent: appData.electronicCommunicationConsent || false,
    communicationConsent: appData.communicationConsent || false,
    // Provenance for administratively backfilled consent. Carried through
    // because approval REPLACES the profile's whole _applicationMeta with
    // this object (mergeProfileOnApproval, profile-application-sync.ts) --
    // without these two fields a backfilled `true` becomes indistinguishable
    // from a client-supplied tick the moment the client is approved, and the
    // documented rollback stops finding them. Spread conditionally so a
    // genuine self-service application carries no provenance at all.
    ...(appData.communicationConsentSource
      ? { communicationConsentSource: appData.communicationConsentSource }
      : {}),
    ...(appData.communicationConsentBackfilledAt
      ? { communicationConsentBackfilledAt: appData.communicationConsentBackfilledAt }
      : {}),
  };
}

// ============================================================================
// Email Data Extraction Functions
// ============================================================================

/**
 * Extract approval email data from application
 */
export function extractApprovalEmailData(
  email: string,
  appData: ApplicationData,
  applicationNumber: string,
) {
  return {
    to: email,
    clientName: `${appData.firstName || ''} ${appData.lastName || ''}`.trim(),
    applicationNumber,
  };
}

/**
 * Extract decline email data from application
 */
export function extractDeclineEmailData(
  email: string,
  appData: ApplicationData,
  reason: string,
  applicationNumber: string,
) {
  return {
    to: email,
    clientName: `${appData.firstName || ''} ${appData.lastName || ''}`.trim(),
    applicationNumber,
    reason: reason || 'Please contact support for more information.',
  };
}

/**
 * Extract admin notification email data from application
 */
export function extractAdminNotificationData(
  email: string,
  appData: ApplicationData,
  applicationId: string,
  approvedBy: string,
): AdminApprovalNotificationData {
  return {
    applicationNumber: applicationId,
    clientName: `${appData.firstName || ''} ${appData.lastName || ''}`.trim(),
    approvedBy: approvedBy || 'Admin',
    // Legacy fields for backward compatibility
    email,
    phone: appData.cellphoneNumber || 'N/A',
    applicationId,
    firstName: appData.firstName || '',
    lastName: appData.lastName || '',
  };
}
