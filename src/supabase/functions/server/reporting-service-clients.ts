/**
 * Client reports: personal book, growth, retention, demographics, and the personal-clients export.
 * One slice of the reporting service — the ReportingService facade in
 * reporting-service.ts binds these as its methods.
 */
/**
 * Reporting Service
 * Fresh file moved to root to fix bundling issues
 */

import {
  personalProfilePage,
  personalClientExportRows,
  readAccountTypeCounts,
  readGrowthCounts,
  readRetentionCounts,
} from './repositories/reporting-profiles-repository.ts';
import { completeClientFiles } from './repositories/client-file-repository.ts';
import { answersSentIn } from './repositories/reporting-applications-repository.ts';
import { applicationMeta } from './application-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';
import type { ApplicationData } from './types.ts';
import { answerList } from '../../../shared/client-profile/answerList.ts';
import {
  CONTACT_METHOD_OPTIONS,
  DOCUMENT_TYPE_OPTIONS,
  EMPLOYMENT_STATUS_OPTIONS,
  GENDER_OPTIONS,
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  PROVINCE_OPTIONS,
  answerLabel,
  sameAnswer,
} from '../../../shared/client-profile/profileAnswers.ts';
import { smokingAnswer } from '../../../shared/client-profile/unanswered.ts';
import { urgencyLabel } from '../../../shared/client-application/words.ts';
import { clientConsents } from '../../../shared/compliance/clientConsents.ts';
import type {
  ReportPeriod,
  KvReportClient,
  ClientGrowthReport,
  ClientRetentionReport,
  ClientDemographicsReport,
} from './reporting-types.ts';

const log = createModuleLogger('reporting-service');

/**
 * Get Personal Clients report
 */
export async function getPersonalClientsReport(): Promise<Record<string, unknown>[]> {
  log.info('Generating Personal Clients report');

  const { items, nextCursor } = await personalProfilePage();
  if (nextCursor) throw new Error('Personal client list requires pagination');
  return items.map((profile: KvReportClient) => {
    const info = (profile.personalInformation || {}) as Record<string, unknown>;

    return {
      'Client ID': profile.userId || 'Unknown',
      Title: info.title || '',
      'First Name': info.firstName || '',
      'Middle Name': info.middleName || '',
      Surname: info.lastName || '',
      'ID Number': info.idNumber || '',
      'Date of Birth': info.dateOfBirth || '',
      Gender: info.gender || '',
      Nationality: info.nationality || '',
      'Marital Status': info.maritalStatus || '',
    };
  });
}

// The answers of an application that no part of the profile asks for again.
const APPLICATION_ANSWERS = [
  'isSATaxResident',
  'numberOfDependants',
  'grossMonthlyIncome',
  'monthlyExpensesEstimate',
  'accountReasons',
  'urgency',
  'existingProducts',
  'financialGoals',
  'bestTimeToContact',
  'whatsappNumber',
  'popiaConsent',
  'faisAcknowledged',
  'electronicCommunicationConsent',
  'communicationConsent',
] as const;

const yesNo = (value: unknown) => (value === true ? 'Yes' : value === false ? 'No' : '');

// Spreadsheet identity comes from the key, including any colons in the user ID.
// Leave the legacy personal-account report and its different population alone.
export async function getPersonalClientsExport(): Promise<Record<string, unknown>[]> {
  log.info('Generating Personal Clients spreadsheet export');
  const rows: Record<string, unknown>[] = [];
  const profiles = new Map<string, Record<string, unknown>>();
  for await (const { key, ...profile } of personalClientExportRows()) {
    profiles.set(key.split(':').slice(1, -1).join(':'), profile);
  }
  const applications = await answersSentIn(APPLICATION_ANSWERS);
  for (const [userId, p] of await completeClientFiles(profiles)) {
    // An approval notes these answers on the profile. Until then, and where an
    // older approval did not, they stand on the application alone.
    const sentIn = applications.get(userId);
    const meta = {
      ...(sentIn && applicationMeta(sentIn as Partial<ApplicationData>)),
      ...(p._applicationMeta as Record<string, unknown> | undefined),
    };
    const consents = clientConsents(
      { ...p, complianceDeclarations: { consents: p.ownConsents } },
      sentIn,
    );

    // What was given at sign-up stays in this block until the profile is edited.
    const signup = (p.personalInformation || {}) as Record<string, unknown>;

    const smoking = smokingAnswer(p);

    // Flatten employers array into first employer
    const employer = (
      Array.isArray(p.employers) && p.employers.length > 0 ? (p.employers[0] ?? {}) : {}
    ) as Record<string, unknown>;

    // Flatten family members into spouse
    const spouse = (
      Array.isArray(p.familyMembers) && p.familyMembers.length > 0
        ? p.familyMembers.find((f: Record<string, unknown>) =>
            sameAnswer(f?.relationship, 'spouse'),
          ) || {}
        : {}
    ) as Record<string, unknown>;

    // Flatten identity documents into first doc
    const idDoc = (
      Array.isArray(p.identityDocuments) && p.identityDocuments.length > 0
        ? (p.identityDocuments[0] ?? {})
        : {}
    ) as Record<string, unknown>;

    rows.push({
      'User ID': userId,
      Title: p.title || signup.title || '',
      'First Name': p.firstName || signup.firstName || '',
      'Middle Name': p.middleName || signup.middleName || '',
      'Last Name': p.lastName || p.surname || signup.lastName || '',
      'Preferred Name': p.preferredName || '',
      'Date of Birth': p.dateOfBirth || signup.dateOfBirth || '',
      Gender: answerLabel(GENDER_OPTIONS, p.gender || signup.gender),
      Nationality: p.nationality || signup.nationality || '',
      'Marital Status': answerLabel(
        MARITAL_STATUS_OPTIONS,
        p.maritalStatus || signup.maritalStatus,
      ),
      'Marital Regime': answerLabel(MARITAL_REGIME_OPTIONS, p.maritalRegime),

      // Identity
      'ID Number': p.idNumber || '',
      'Passport Number': p.passportNumber || '',
      'Tax Number': p.taxNumber || signup.taxNumber || '',
      'ID Doc Type': answerLabel(DOCUMENT_TYPE_OPTIONS, idDoc.type),
      'ID Doc Number': idDoc.number || '',
      'ID Doc Country': idDoc.countryOfIssue || '',
      'ID Verified': idDoc.isVerified ? 'Yes' : 'No',

      // Contact
      Email: p.email || signup.email || '',
      'Secondary Email': p.secondaryEmail || '',
      Phone: p.phoneNumber || signup.cellphone || '',
      'Alternative Phone': p.alternativePhone || '',
      'Preferred Contact Method': answerLabel(CONTACT_METHOD_OPTIONS, p.preferredContactMethod),

      // Residential Address
      'Address Line 1': p.residentialAddressLine1 || '',
      'Address Line 2': p.residentialAddressLine2 || '',
      Suburb: p.residentialSuburb || '',
      City: p.residentialCity || '',
      Province: answerLabel(PROVINCE_OPTIONS, p.residentialProvince),
      'Postal Code': p.residentialPostalCode || '',
      Country: p.residentialCountry || '',

      // Employment
      'Employment Status': answerLabel(EMPLOYMENT_STATUS_OPTIONS, p.employmentStatus),
      'Job Title': employer.jobTitle || '',
      Employer: employer.employerName || '',
      Industry: employer.industry || '',
      'Self-Employed Company': p.selfEmployedCompanyName || '',
      'Self-Employed Industry': p.selfEmployedIndustry || '',
      'Self-Employed Description': p.selfEmployedDescription || '',

      // Financial. Sign-up and approval store 0 for an income nobody gave.
      'Gross Monthly Income': p.grossMonthlyIncome || p.grossIncome || '',
      'Net Monthly Income': p.netMonthlyIncome || p.netIncome || '',
      'Gross Annual Income': p.grossAnnualIncome || '',
      'Net Annual Income': p.netAnnualIncome || '',

      // Spouse / Family
      'Spouse Name': spouse.fullName || '',
      'Spouse DOB': spouse.dateOfBirth || '',
      'Spouse Notes': spouse.notes || '',

      // Emergency Contact
      'Emergency Contact': p.emergencyContactName || '',
      'Emergency Contact Relationship': p.emergencyContactRelationship || '',
      'Emergency Contact Phone': p.emergencyContactPhone || '',

      // Health
      Smoker: smoking ? (smoking === 'current' ? 'Yes' : 'No') : '',
      'Has Chronic Conditions': yesNo(p.hasChronicConditions),
      'Blood Type': p.bloodType || '',

      // Application Meta
      'SA Tax Resident': yesNo(meta.isSATaxResident),
      'Number of Dependants': meta.numberOfDependants || '',
      'Gross Income Range': meta.grossMonthlyIncomeRange || '',
      'Monthly Expenses Range': meta.monthlyExpensesRange || '',
      'Services Requested': answerList(meta.servicesRequested).join('; '),
      Urgency: urgencyLabel(meta.urgency),
      'Existing Products': answerList(meta.existingProducts).join('; '),
      'Financial Goals': meta.financialGoals || '',
      'Best Time to Contact': meta.bestTimeToContact || '',
      'WhatsApp Number': meta.whatsappNumber || '',
      'POPIA Consent': yesNo(consents.popia),
      'FAIS Acknowledged': yesNo(consents.fais),
      'Electronic Comms Consent': yesNo(consents.electronic),
      'Marketing Consent': yesNo(consents.marketing),
    });
  }
  return rows;
}

// ========================================================================
// CLIENT REPORTS
// ========================================================================

/**
 * Get client growth report
 */
export async function getClientGrowthReport(period: ReportPeriod): Promise<ClientGrowthReport> {
  log.info('Generating client growth report', { period });

  const { total, buckets } = await readGrowthCounts(period);
  const grouped: Record<string, number> = {};
  buckets.forEach(({ date, count }) => {
    let key: string;

    if (period === 'day') {
      key = date.toISOString().split('T')[0];
    } else if (period === 'week') {
      const weekStart = new Date(date);
      weekStart.setUTCDate(date.getUTCDate() - date.getUTCDay());
      key = weekStart.toISOString().split('T')[0];
    } else if (period === 'month') {
      key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    } else {
      key = String(date.getUTCFullYear());
    }

    grouped[key] = (grouped[key] || 0) + count;
  });

  const data = Object.entries(grouped)
    .map(([period, count]) => ({
      period,
      count,
    }))
    .sort((a, b) => a.period.localeCompare(b.period));

  return {
    data,
    total,
  };
}

/**
 * Get client retention report
 */
export async function getClientRetentionReport(): Promise<ClientRetentionReport> {
  log.info('Generating client retention report');

  return {
    ...(await readRetentionCounts()),
    // As before, a point-in-time count cannot establish retention over time.
    retentionRate: 0,
  };
}

/**
 * Get client demographics report
 */
export async function getClientDemographicsReport(): Promise<ClientDemographicsReport> {
  log.info('Generating client demographics report');

  const groups = await readAccountTypeCounts();
  const total = Array.from(groups.values()).reduce((sum, count) => sum + count, 0);
  return {
    total,
    byAccountType: Array.from(groups, ([type, count]) => ({
      type,
      count,
      percentage: (count / total) * 100,
    })),
  };
}
