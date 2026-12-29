import type { Client, ProfileData } from '../../types';
import { isAnswer, normalizeProfileExtensionFields } from '@/shared/client-profile';
import { normalizeComplianceReview } from '@/shared/compliance';

/**
 * The fields added in 2026-11 (postal address, smoking history, alcohol,
 * compliance, goals, planning), complete and typed, from whatever is stored.
 */
export function extensionFieldsFrom(record: unknown) {
  const r = (record && typeof record === 'object' ? record : {}) as Record<string, unknown>;
  return {
    ...normalizeProfileExtensionFields(r),
    complianceReview: normalizeComplianceReview(r.complianceReview),
  };
}

/**
 * What the editor shows until the client's record has loaded, and for whatever
 * the record does not say. A question nobody has answered starts empty: with an
 * answer already chosen, staff read it as the client's, and the first save made
 * it so (`shared/client-profile/unanswered.ts`).
 */
export function initialProfile(clientData: Client): ProfileData {
  const initialPersonalInfo = clientData.profile?.personalInformation;
  const maritalStatus = initialPersonalInfo?.maritalStatus;

  return {
    title: initialPersonalInfo?.title || '',
    firstName: initialPersonalInfo?.firstName || clientData.firstName || '',
    middleName: initialPersonalInfo?.middleName || '',
    lastName: initialPersonalInfo?.lastName || clientData.lastName || '',
    dateOfBirth: initialPersonalInfo?.dateOfBirth || '',
    gender: initialPersonalInfo?.gender || '',
    nationality: initialPersonalInfo?.nationality || '',
    taxNumber: initialPersonalInfo?.taxNumber || '',
    // Until 2026-12 a sign-up stored "single" for everybody.
    maritalStatus: maritalStatus && isAnswer('maritalStatus', maritalStatus) ? maritalStatus : '',
    maritalRegime: initialPersonalInfo?.maritalRegime || '',
    grossIncome: initialPersonalInfo?.grossIncome || 0,
    netIncome: initialPersonalInfo?.netIncome || 0,
    grossMonthlyIncome:
      initialPersonalInfo?.grossMonthlyIncome || initialPersonalInfo?.grossIncome || 0,
    netMonthlyIncome: initialPersonalInfo?.netMonthlyIncome || initialPersonalInfo?.netIncome || 0,
    grossAnnualIncome:
      initialPersonalInfo?.grossAnnualIncome ||
      (initialPersonalInfo?.grossMonthlyIncome || initialPersonalInfo?.grossIncome || 0) * 12,
    netAnnualIncome:
      initialPersonalInfo?.netAnnualIncome ||
      (initialPersonalInfo?.netMonthlyIncome || initialPersonalInfo?.netIncome || 0) * 12,
    email: initialPersonalInfo?.email || clientData.email || '',
    secondaryEmail: initialPersonalInfo?.secondaryEmail || '',
    phoneNumber: initialPersonalInfo?.phoneNumber || '',
    alternativePhone: initialPersonalInfo?.alternativePhone || '',
    preferredContactMethod: initialPersonalInfo?.preferredContactMethod || '',
    emergencyContactName: initialPersonalInfo?.emergencyContactName || '',
    emergencyContactRelationship: initialPersonalInfo?.emergencyContactRelationship || '',
    emergencyContactPhone: initialPersonalInfo?.emergencyContactPhone || '',
    emergencyContactEmail: initialPersonalInfo?.emergencyContactEmail || '',

    // Identity Fields - Initialize with defaults to avoid uncontrolled input warning
    idCountry: initialPersonalInfo?.idCountry || 'South Africa',
    idNumber: initialPersonalInfo?.idNumber || '',
    passportCountry: initialPersonalInfo?.passportCountry || '',
    passportNumber: initialPersonalInfo?.passportNumber || '',
    employmentCountry: initialPersonalInfo?.employmentCountry || '',
    workPermitNumber: initialPersonalInfo?.workPermitNumber || '',

    identityDocuments: initialPersonalInfo?.identityDocuments || [],
    residentialAddressLine1: initialPersonalInfo?.residentialAddressLine1 || '',
    residentialAddressLine2: initialPersonalInfo?.residentialAddressLine2 || '',
    residentialSuburb: initialPersonalInfo?.residentialSuburb || '',
    residentialCity: initialPersonalInfo?.residentialCity || '',
    residentialProvince: initialPersonalInfo?.residentialProvince || '',
    residentialPostalCode: initialPersonalInfo?.residentialPostalCode || '',
    residentialCountry: initialPersonalInfo?.residentialCountry || '',
    proofOfResidenceUploaded: initialPersonalInfo?.proofOfResidenceUploaded || false,
    proofOfResidenceFileName: initialPersonalInfo?.proofOfResidenceFileName,
    proofOfResidencePath: initialPersonalInfo?.proofOfResidencePath,
    workAddressLine1: initialPersonalInfo?.workAddressLine1 || '',
    workAddressLine2: initialPersonalInfo?.workAddressLine2 || '',
    workSuburb: initialPersonalInfo?.workSuburb || '',
    workCity: initialPersonalInfo?.workCity || '',
    workProvince: initialPersonalInfo?.workProvince || '',
    workPostalCode: initialPersonalInfo?.workPostalCode || '',
    workCountry: initialPersonalInfo?.workCountry || '',
    employmentStatus: initialPersonalInfo?.employmentStatus || '',
    employers: initialPersonalInfo?.employers || [],
    selfEmployedCompanyName: initialPersonalInfo?.selfEmployedCompanyName || '',
    selfEmployedIndustry: initialPersonalInfo?.selfEmployedIndustry || '',
    selfEmployedDescription: initialPersonalInfo?.selfEmployedDescription || '',
    additionalIncomeSources: initialPersonalInfo?.additionalIncomeSources || [],
    height: initialPersonalInfo?.height || 0,
    heightUnit: initialPersonalInfo?.heightUnit || 'cm',
    weight: initialPersonalInfo?.weight || 0,
    weightUnit: initialPersonalInfo?.weightUnit || 'kg',
    bloodType: initialPersonalInfo?.bloodType || '',
    smokerStatus: initialPersonalInfo?.smokerStatus,
    hasChronicConditions: initialPersonalInfo?.hasChronicConditions,
    chronicConditions: initialPersonalInfo?.chronicConditions || [],
    familyMembers: initialPersonalInfo?.familyMembers || [],
    bankAccounts: initialPersonalInfo?.bankAccounts || [],
    riskAssessment: initialPersonalInfo?.riskAssessment || {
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
    assets: initialPersonalInfo?.assets || [],
    liabilities: initialPersonalInfo?.liabilities || [],
    budgetExpenses: initialPersonalInfo?.budgetExpenses || [],
    ...extensionFieldsFrom(initialPersonalInfo),
  };
}
