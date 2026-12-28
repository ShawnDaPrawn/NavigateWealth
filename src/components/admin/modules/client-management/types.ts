// Domain Types
// Re-exports from shared types (§9.3 — single source of truth)
export type {
  AccountStatus,
  AccountType,
  ApplicationStatus,
  ClientSecurity,
  Address,
  BaseClient,
  RiskAssessment,
} from '../../../../shared/types';
import type { BaseClient, RiskAssessment } from '../../../../shared/types';
import type {
  EmployerBenefits,
  OccupationalDuties,
  ProfileExtensionFields,
} from '../../../../shared/client-profile';
import type { ComplianceReview } from '../../../../shared/compliance';
import type {
  ClientDirectoryEntry,
  ClientDirectoryResponse,
} from '../../../../shared/types/client-directory';

/** Dashboard display mode for ClientOverviewTab — Phase C */
export type { DashboardMode } from './components/clientOverviewConstants';

export type KYCStatus = 'Verified' | 'Pending' | 'Rejected' | 'Expired' | string;

export interface Client extends BaseClient {
  preferredName: string;
  createdAt: string;
  /**
   * The Supabase Auth login identity. `BaseClient.email` is the CONTACT
   * address, which differs from this one for a client enrolled on somebody
   * else's mailbox (a minor on a parent's address). Show this wherever the
   * question is "what does this person sign in with"; show `email` wherever it
   * is "where does their mail go".
   */
  signInEmail?: string;
  /** True when `email` and `signInEmail` differ — a linked household record. */
  emailIsShared?: boolean;
  applicationNumber?: string;
  /**
   * The client's readable number, `NAV-ZA-0001`. Issued once by the database
   * and copied onto the profile (migration 20261210180053_client_numbers.sql).
   * Absent for staff test profiles and for the moment before a new client's
   * profile is first written.
   */
  clientNumber?: string;
  applicationStatus: string;
  accountType?: string;
  deleted: boolean;
  suspended: boolean;
  profile?: ClientProfile;
  application?: ClientApplication;
}

export interface ClientFilters {
  search?: string;
  adviserId?: string;
  productType?: string;
  ageBand?: string;
  gender?: string;
  kycStatus?: KYCStatus;
  riskScore?: string;
  tags?: string[];
  accountStatus?: 'all' | 'active' | 'suspended' | 'closed';
}

export interface ClientProfile {
  personalInformation?: ProfileData;
  role?: string;
  /** Backward-compatible index for legacy profile fields not yet typed */
  [key: string]: unknown;
}

export interface ClientApplication {
  id: string;
  status: string;
  type: string;
  /** Backward-compatible index for additional application fields */
  [key: string]: unknown;
}

// Interfaces extracted from ClientProfileViewerFull.tsx
export interface BankAccount {
  id: string;
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  accountType: string;
  branchCode: string;
  isPrimary: boolean;
  customBankName?: string;
  customBranchCode?: string;
  proofOfBankDocument?: string;
  proofOfBankFileName?: string;
}

export interface FamilyMember {
  id: string;
  fullName: string;
  relationship: string;
  dateOfBirth: string;
  gender: string;
  idPassportNumber: string;
  isFinanciallyDependent: boolean;
  isIncludedInEstatePlanning: boolean;
  shareProfileInformation: boolean;
  shareEmail: string;
  notes: string;
}

export interface Asset {
  id: string;
  type: string;
  name: string;
  description: string;
  value: number;
  ownershipType: string;
  provider: string;
  customType?: string;
}

export interface Liability {
  id: string;
  type: string;
  name: string;
  description: string;
  provider: string;
  outstandingBalance: number;
  monthlyPayment: number;
  interestRate: number;
  customType?: string;
}

export type IdentityDocumentType =
  | 'national-id'
  | 'passport'
  | 'drivers-license'
  | 'proof-of-residence'
  | 'proof-primary-bank-account'
  | 'utility-bill';

export interface IdentityDocument {
  id: string;
  type: IdentityDocumentType;
  number: string;
  countryOfIssue: string;
  expiryDate: string;
  fileName?: string;
  fileSize?: number;
  uploadDate?: string;
  isVerified: boolean;
  fileUrl?: string;
}

export interface IncomeSource {
  id: string;
  sourceType: string;
  description: string;
  monthlyIncome: number;
  startDate: string;
}

export interface Employer {
  id: string;
  jobTitle: string;
  employerName: string;
  industry: string;
  /** Group benefits through this employer. Absent on records saved before 2026-11. */
  benefits?: EmployerBenefits;
  /**
   * The client's main employer. Kept first in the list; see
   * shared/client-profile/employerRole.ts. Absent on records saved before
   * 2026-11, where the first employer is the primary one.
   */
  isPrimary?: boolean;
  /** Share of working time on admin, travel, supervision and manual duties (percent, sums to 100). */
  occupationalDuties?: OccupationalDuties;
}

export interface ChronicCondition {
  id: string;
  conditionName: string;
  monthDiagnosed: string;
  yearDiagnosed: string;
  onTreatment: boolean;
  treatingDoctor: string;
}

export interface BudgetExpense {
  id: string;
  description: string;
  amount: number;
  category: 'needs' | 'wants' | 'savings';
}

/**
 * The client's profile record as the admin viewer edits it. Fields added in
 * 2026-11 come from `ProfileExtensionFields` (shared with the client portal);
 * `complianceReview` is the staff-only half of the compliance record and is
 * never sent to the client.
 */
export interface ProfileData extends ProfileExtensionFields {
  complianceReview: ComplianceReview;
  title: string;
  firstName: string;
  middleName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  nationality: string;
  taxNumber: string;
  maritalStatus: string;
  maritalRegime: string;
  grossIncome: number;
  netIncome: number;
  grossMonthlyIncome: number;
  netMonthlyIncome: number;
  grossAnnualIncome: number;
  netAnnualIncome: number;
  email: string;
  secondaryEmail: string;
  phoneNumber: string;
  alternativePhone: string;
  preferredContactMethod: string;
  emergencyContactName: string;
  emergencyContactRelationship: string;
  emergencyContactPhone: string;
  emergencyContactEmail: string;

  // Identity Fields
  idCountry: string;
  idNumber: string;
  passportCountry: string;
  passportNumber: string;
  employmentCountry: string;
  workPermitNumber: string;

  identityDocuments: IdentityDocument[];
  residentialAddressLine1: string;
  residentialAddressLine2: string;
  residentialSuburb: string;
  residentialCity: string;
  residentialProvince: string;
  residentialPostalCode: string;
  residentialCountry: string;
  proofOfResidenceUploaded: boolean;
  proofOfResidenceFileName?: string;
  proofOfResidencePath?: string;
  workAddressLine1: string;
  workAddressLine2: string;
  workSuburb: string;
  workCity: string;
  workProvince: string;
  workPostalCode: string;
  workCountry: string;
  employmentStatus: string;
  employers: Employer[];
  selfEmployedCompanyName: string;
  selfEmployedIndustry: string;
  selfEmployedDescription: string;
  additionalIncomeSources?: IncomeSource[];
  height: number;
  heightUnit: 'cm' | 'ft';
  weight: number;
  weightUnit: 'kg' | 'lbs';
  bloodType: string;
  /** Undefined until answered (`smokingAnswer`). */
  smokerStatus?: boolean;
  /** Undefined until answered. */
  hasChronicConditions?: boolean;
  chronicConditions: ChronicCondition[];
  familyMembers: FamilyMember[];
  bankAccounts: BankAccount[];
  riskAssessment: RiskAssessment;
  assets: Asset[];
  liabilities: Liability[];
  budgetExpenses?: BudgetExpense[];
}

// API Responses
/**
 * A directory entry as this module models it: the shared wire shape plus the
 * nested profile and application objects it knows how to read.
 */
export interface ApiUser extends ClientDirectoryEntry {
  profile?: ClientProfile;
  application?: ClientApplication;
}

export type GetClientsResponse = ClientDirectoryResponse<ApiUser>;

export interface UpdateClientMetadataResponse {
  success: boolean;
  /** Server may return additional fields */
  [key: string]: unknown;
}

export interface GetClientProfileResponse {
  success: boolean;
  data: ProfileData;
}

/** Shape returned by POST /clients/maintenance/cleanup */
export interface CleanupResult {
  success: boolean;
  dryRun: boolean;
  totalProfilesScanned: number;
  orphanedProfilesClosed: number;
  deletedStatusBackfilled: number;
  suspendedStatusBackfilled: number;
  durationMs: number;
  timestamp: string;
  affectedRecords: Array<{
    userId: string;
    action: 'orphan_closed' | 'deleted_backfill' | 'suspended_backfill';
    previousAccountStatus?: string;
    newAccountStatus: string;
  }>;
}

/** Shape returned by POST /kv-cleanup/run */
export interface KvCleanupCategoryResult {
  keysFound: number;
  keysDeleted: number;
  sampleKeys: string[];
}

export interface KvCleanupResult {
  success: boolean;
  dryRun: boolean;
  retentionDays: number;
  categories: {
    rateLimits: KvCleanupCategoryResult;
    expiredNewsletterTokens: KvCleanupCategoryResult;
    oldContactForms: KvCleanupCategoryResult;
    oldQuoteRequests: KvCleanupCategoryResult;
    staleAuditEntries: KvCleanupCategoryResult;
    /** Not in an answer from before this clean-up learned about them. */
    expiredReplies?: KvCleanupCategoryResult;
  };
  totalKeysFound: number;
  totalKeysDeleted: number;
  timestamp: string;
  durationMs: number;
}
