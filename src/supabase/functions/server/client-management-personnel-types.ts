export type UserRole =
  'super_admin' | 'admin' | 'adviser' | 'paraplanner' | 'compliance' | 'viewer';
export type PersonnelStatus = 'active' | 'suspended' | 'pending';
export type FSCAStatus = 'active' | 'debarred' | 'pending';

export interface PersonnelDocument {
  id: string;
  name: string;
  type: 'qualification' | 'cpd' | 'identification' | 'other';
  url: string;
  /** Storage path in the private personnel-documents bucket (uploaded files). */
  path?: string;
  uploadedAt: string;
  expiryDate?: string;
}

export interface PersonnelProfile {
  id: string; // Links to auth.users.id
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  status: PersonnelStatus;

  // Professional Details
  jobTitle?: string;
  branch?: string;
  managerId?: string | null; // Reporting line (null: none)
  /** Shown to the clients this person looks after. Older records have the second. */
  phone?: string;
  cellphone?: string;

  // Identity (personal information: used for FIC Directive 8 staff screening).
  // Never logged, never in an audit summary; see STAFF_IDENTITY_FIELDS.
  /** South African ID number (13 digits). A person has this or a passport. */
  idNumber?: string;
  passportNumber?: string;
  /** YYYY-MM-DD */
  dateOfBirth?: string;
  nationality?: string;

  // Compliance & Regulatory
  fspReference?: string;
  fscaStatus?: FSCAStatus;
  qualifications?: {
    re5: boolean;
    cfp: boolean;
    cob: boolean; // Class of Business
    other?: string[];
  };
  cpdPoints?: {
    year: number;
    points: number;
    required: number;
  }[];
  documents?: PersonnelDocument[];

  // Commission & Revenue
  commissionSplit: number; // e.g., 0.70 for 70%
  commissionEntity?: 'personal' | 'company';
  commissionReference?: string;

  // Metadata
  createdAt: string;
  updatedAt: string;
  lastLogin?: string;
  invitedAt?: string;
}

export interface CreatePersonnelPayload {
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
  status?: PersonnelStatus;
  commissionSplit?: number;
  fscaStatus?: FSCAStatus;
}

/**
 * The identity fields on a staff record. The list endpoint leaves them out for
 * a caller who may not open staff profiles or work in Compliance.
 */
export const STAFF_IDENTITY_FIELDS = [
  'idNumber',
  'passportNumber',
  'dateOfBirth',
  'nationality',
] as const satisfies readonly (keyof PersonnelProfile)[];
