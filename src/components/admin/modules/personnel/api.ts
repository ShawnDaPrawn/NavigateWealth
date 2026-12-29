/**
 * Personnel Module API Layer
 * Navigate Wealth Admin Dashboard
 *
 * Updated to use Backend API (KV Store) instead of direct Supabase Table calls.
 * This fixes the "Could not find the table 'public.personnel'" errors.
 */

import { api } from '../../../../utils/api/client';
import { logger } from '../../../../utils/logger';
import { isNetworkFailure } from '../../../../utils/network/connectivity';
import type {
  Personnel,
  PersonnelDocument,
  InvitePersonnelInput,
  UpdatePersonnelInput,
  AddPersonnelDocumentInput,
  ClientSummary,
  PersonnelFilters,
  SuperAdminProfile,
  OwnPermissions,
  PermissionSet,
  UpdatePermissionsInput,
} from './types';

// ============================================================================
// PERSONNEL OPERATIONS
// ============================================================================

/**
 * Fetch all personnel members
 */
export async function fetchPersonnel(filters?: Partial<PersonnelFilters>): Promise<Personnel[]> {
  try {
    const response = await api.get<{ data: Personnel[] }>('personnel/list');
    const personnel = (response.data || []).map((p) =>
      normalisePersonnel(p as Parameters<typeof normalisePersonnel>[0]),
    );

    // Client-side filtering if needed (though backend handles role filtering)
    // The backend returns all personnel visible to the user.
    // We can apply further filters here if necessary.
    let filtered = personnel;

    if (filters?.roles && filters.roles.length > 0) {
      filtered = filtered.filter((p: Personnel) => filters.roles?.includes(p.role));
    }

    if (filters?.statuses && filters.statuses.length > 0) {
      filtered = filtered.filter((p: Personnel) => filters.statuses?.includes(p.status));
    }

    return filtered;
  } catch (error) {
    // Rethrow: an empty list would read as "No personnel yet".
    logger.error('[API] Failed to fetch personnel', error, { filters });
    throw error;
  }
}

/**
 * Fetch a single personnel member by ID
 */
export async function fetchPersonnelById(id: string): Promise<Personnel | null> {
  try {
    const list = await fetchPersonnel();
    const found = list.find((p) => p.id === id);

    if (!found) {
      return null;
    }

    return found;
  } catch (error) {
    logger.error('[API] Failed to fetch personnel', error, { id });
    return null;
  }
}

/**
 * Invite a new personnel member
 */
export async function invitePersonnel(input: InvitePersonnelInput): Promise<Personnel> {
  try {
    const response = await api.post<{ data: Personnel }>('personnel/invite', input);
    return response.data;
  } catch (error) {
    logger.error('[API] Failed to invite personnel', error, { role: input.role });
    throw error;
  }
}

/**
 * Create a personnel account directly (admin creates account + sends credentials).
 * Returns the created profile and an optional password recovery link.
 */
export async function createPersonnelAccount(input: InvitePersonnelInput): Promise<{
  profile: Personnel;
  recoveryLink: string | null;
}> {
  try {
    const response = await api.post<{
      data: { profile: Personnel; recoveryLink: string | null };
    }>('personnel/create-account', input);
    return {
      profile: normalisePersonnel(
        response.data.profile as Partial<Personnel> & Record<string, unknown>,
      ),
      recoveryLink: response.data.recoveryLink,
    };
  } catch (error) {
    logger.error('[API] Failed to create personnel account', error, { role: input.role });
    throw error;
  }
}

/**
 * Resend invitation email to a pending personnel member
 */
export async function resendPersonnelInvite(
  personnelId: string,
): Promise<{ success: boolean; email: string }> {
  try {
    const response = await api.post<{ data: { success: boolean; email: string } }>(
      `personnel/resend-invite/${personnelId}`,
    );
    return response.data;
  } catch (error) {
    logger.error('[API] Failed to resend personnel invite', error, { personnelId });
    throw error;
  }
}

/**
 * Cancel (revoke) a pending personnel invitation
 */
export async function cancelPersonnelInvite(
  personnelId: string,
): Promise<{ success: boolean; email: string }> {
  try {
    const response = await api.delete<{ data: { success: boolean; email: string } }>(
      `personnel/invite/${personnelId}`,
    );
    return response.data;
  } catch (error) {
    logger.error('[API] Failed to cancel personnel invite', error, { personnelId });
    throw error;
  }
}

/**
 * Update personnel information
 */
export async function updatePersonnel(
  id: string,
  updates: Partial<UpdatePersonnelInput>,
): Promise<Personnel> {
  try {
    const response = await api.put<{ data: Personnel }>(`personnel/${id}`, updates);
    return response.data;
  } catch (error) {
    // Field names only: the values can include an ID number or date of birth.
    logger.error('[API] Failed to update personnel', error, { id, fields: Object.keys(updates) });
    throw error;
  }
}

/**
 * Delete personnel member
 */
export async function deletePersonnel(id: string): Promise<void> {
  try {
    // Use update to set status to 'suspended' as we don't have a hard delete endpoint yet
    // Or check if backend supports DELETE
    // Current backend routes don't show DELETE /:id, so we'll simulate soft delete or fail.
    // Ideally we should add DELETE to backend.
    // For now, let's assume we update status to suspended.

    await api.put(`personnel/${id}`, { status: 'suspended' });
  } catch (error) {
    logger.error('[API] Failed to delete personnel', error, { id });
    throw error;
  }
}

// ============================================================================
// COMPLIANCE DOCUMENTS (uploaded files)
// ============================================================================

export type ComplianceDocumentType = 'qualification' | 'cpd' | 'identification' | 'other';

/** Upload a compliance document file for a staff member (private storage). */
export async function uploadPersonnelDocument(
  personnelId: string,
  file: File,
  meta: { name: string; type: ComplianceDocumentType },
): Promise<PersonnelDocument> {
  try {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('name', meta.name);
    form.append('type', meta.type);
    const response = await api.post<{ data: PersonnelDocument }>(
      `personnel/${personnelId}/documents/upload`,
      form,
    );
    return response.data;
  } catch (error) {
    logger.error('[API] Failed to upload personnel document', error, { personnelId });
    throw error;
  }
}

/** A short-lived link to open one of a staff member's documents. */
export async function fetchPersonnelDocumentUrl(
  personnelId: string,
  documentId: string,
): Promise<string> {
  const response = await api.get<{ data: { url: string } }>(
    `personnel/${personnelId}/documents/${documentId}/url`,
  );
  return response.data.url;
}

// ============================================================================
// ACCOUNT ACCESS (shared /security routes — they act on any signed-in user)
// ============================================================================

interface SecurityResult {
  success: boolean;
  error?: string;
}

/**
 * Suspend a staff member's sign-in.
 *
 * `POST /security/:userId/suspend` sets `security:{id}.suspended`, which the
 * auth middleware checks on every request for every account (staff included),
 * and records the reason and the acting admin. The personnel record's own
 * status is then set to `suspended` so the staff list shows it.
 */
export async function suspendPersonnelAccess(id: string, reason: string): Promise<void> {
  try {
    const result = await api.post<SecurityResult>(`/security/${id}/suspend`, {
      suspended: true,
      reason: reason.trim() || undefined,
    });
    if (!result?.success) throw new Error(result?.error || 'Could not suspend access');
    await api.put(`personnel/${id}`, { status: 'suspended' });
  } catch (error) {
    logger.error('[API] Failed to suspend personnel access', error, { id });
    throw error;
  }
}

/** Lift a suspension set by {@link suspendPersonnelAccess}. */
export async function restorePersonnelAccess(id: string): Promise<void> {
  try {
    const result = await api.post<SecurityResult>(`/security/${id}/suspend`, {
      suspended: false,
    });
    if (!result?.success) throw new Error(result?.error || 'Could not restore access');
    await api.put(`personnel/${id}`, { status: 'active' });
  } catch (error) {
    logger.error('[API] Failed to restore personnel access', error, { id });
    throw error;
  }
}

/** A throwaway password nobody sees: the staff member chooses their own from the link. */
export function makeThrowawayPassword(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  // One of each character class in case the project enforces them.
  return `Aa1!${hex}`;
}

/**
 * Send a staff member a password reset link.
 *
 * `POST /security/:userId/password` with `emailPassword: true` is the admin
 * reset: it replaces the password with one nobody is told, signs the account
 * out everywhere, and emails a single-use "Choose a new password" link (the
 * message is written for the admin panel). The password sent here is random
 * and never shown.
 */
export async function sendPersonnelPasswordReset(id: string): Promise<void> {
  try {
    const result = await api.post<SecurityResult & { linkSent?: boolean }>(
      `/security/${id}/password`,
      {
        currentPassword: 'admin-override',
        newPassword: makeThrowawayPassword(),
        emailPassword: true,
      },
    );
    if (!result?.success) throw new Error(result?.error || 'Could not send the reset link');
    if (result.linkSent === false) {
      throw new Error('the email was refused. Their old password no longer works, so try again.');
    }
  } catch (error) {
    logger.error('[API] Failed to send personnel password reset', error, { id });
    throw error;
  }
}

// ============================================================================
// PERSONNEL CLIENTS OPERATIONS
// ============================================================================

export interface ReassignClientsResult {
  reassigned: string[];
  skipped: Array<{ clientId: string; reason: 'not_found' | 'not_assigned' }>;
}

/** The server's per-request limit (MAX_REASSIGN_BATCH in the reassign service). */
export const REASSIGN_BATCH_SIZE = 200;

/**
 * Move clients from one staff member to another (super admin). Only clients
 * still assigned to `fromId` move; the rest come back as skipped.
 */
export async function reassignPersonnelClients(
  fromId: string,
  toPersonnelId: string,
  clientIds: string[],
): Promise<ReassignClientsResult> {
  // The server takes at most REASSIGN_BATCH_SIZE ids per request, so a large
  // book moves in batches, one after another.
  const merged: ReassignClientsResult = { reassigned: [], skipped: [] };
  for (let i = 0; i < clientIds.length; i += REASSIGN_BATCH_SIZE) {
    const batch = clientIds.slice(i, i + REASSIGN_BATCH_SIZE);
    try {
      const response = await api.post<{ data: ReassignClientsResult }>(
        `personnel/${fromId}/clients/reassign`,
        { toPersonnelId, clientIds: batch },
      );
      merged.reassigned.push(...response.data.reassigned);
      merged.skipped.push(...response.data.skipped);
    } catch (error) {
      logger.error('[API] Failed to reassign clients', error, { fromId, toPersonnelId });
      if (merged.reassigned.length === 0) throw error;
      const reason = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(
        `Moved ${merged.reassigned.length} of ${clientIds.length} clients, then the rest failed: ${reason}`,
        { cause: error },
      );
    }
  }
  return merged;
}

/**
 * Fetch clients assigned to a personnel member
 */
export async function fetchPersonnelClients(personnelId: string): Promise<ClientSummary[]> {
  try {
    const response = await api.get<{ data: ClientSummary[] }>(`personnel/${personnelId}/clients`);
    return response.data || [];
  } catch (error) {
    logger.error('[API] Failed to fetch personnel clients', error, { personnelId });
    throw error; // An empty book would read as "no clients assigned".
  }
}

// ============================================================================
// PERSONNEL DOCUMENTS OPERATIONS
// ============================================================================

/**
 * Add a document to a personnel member
 */
export async function addPersonnelDocument(
  input: AddPersonnelDocumentInput,
): Promise<PersonnelDocument> {
  try {
    const response = await api.post<{ data: PersonnelDocument[] }>(
      `personnel/${input.personnelId}/documents`,
      input,
    );

    // The backend returns { data: documents[] }, but we need to return the new document.
    // For now, return the last one or a mock since the backend API contract is slightly different.
    const docs = response.data || [];
    return (
      docs[docs.length - 1] || {
        id: `doc-${Date.now()}`,
        name: input.name,
        type: input.type,
        url: input.url,
        uploadedAt: new Date().toISOString(),
      }
    );
  } catch (error) {
    logger.error('[API] Failed to add document', error, { personnelId: input.personnelId });
    throw error;
  }
}

// ============================================================================
// SUPER ADMIN OPERATIONS
// ============================================================================

/**
 * Fetch super admin profile
 */
export async function fetchSuperAdminProfile(): Promise<SuperAdminProfile | null> {
  try {
    // Reuse fetchPersonnel list and find the super admin
    const list = await fetchPersonnel({ roles: ['super_admin'] });
    const superAdmin = list.find((p) => p.role === 'super_admin');

    if (!superAdmin) return null;

    return {
      id: superAdmin.id,
      name: superAdmin.name,
      firstName: superAdmin.firstName,
      lastName: superAdmin.lastName,
      email: superAdmin.email,
      phone: superAdmin.phone,
      company: superAdmin.branch,
      updatedAt: superAdmin.updatedAt,
    };
  } catch (error) {
    logger.error('[API] Failed to fetch super admin', error);
    return null;
  }
}

/**
 * Update super admin profile
 */
export async function updateSuperAdminProfile(
  updates: Partial<SuperAdminProfile>,
): Promise<SuperAdminProfile> {
  try {
    const existing = await fetchSuperAdminProfile();
    if (!existing) throw new Error('Super Admin not found');

    // Map SuperAdminProfile updates to UpdatePersonnelInput
    const payload = {
      firstName: updates.firstName,
      lastName: updates.lastName,
      phone: updates.phone,
      branch: updates.company,
    };

    const response = await api.put<{ data: Personnel }>(`personnel/${existing.id}`, payload);
    const updated = response.data;

    return {
      id: updated.id,
      name: updated.name,
      firstName: updated.firstName,
      lastName: updated.lastName,
      email: updated.email,
      phone: updated.phone,
      company: updated.branch,
      updatedAt: updated.updatedAt,
    };
  } catch (error) {
    logger.error('[API] Failed to update super admin', error, { fields: Object.keys(updates) });
    throw error;
  }
}

// ============================================================================
// PERMISSIONS OPERATIONS
// ============================================================================

/**
 * Fetch permissions for a specific personnel member (admin use)
 */
export async function fetchPermissions(personnelId: string): Promise<PermissionSet> {
  try {
    const response = await api.get<{ data: PermissionSet }>(`personnel/permissions/${personnelId}`);
    return response.data;
  } catch (error) {
    logger.error('[API] Failed to fetch permissions', error, { personnelId });
    throw error;
  }
}

/**
 * Update permissions for a specific personnel member (admin use)
 */
export async function updatePermissions(input: UpdatePermissionsInput): Promise<PermissionSet> {
  try {
    const response = await api.put<{ data: PermissionSet }>(
      `personnel/permissions/${input.personnelId}`,
      { modules: input.modules, expectedUpdatedAt: input.expectedUpdatedAt },
      { retryTransientFailures: false },
    );
    return response.data;
  } catch (error) {
    logger.error('[API] Failed to update permissions', error, { personnelId: input.personnelId });
    throw error;
  }
}

/**
 * Fetch permissions for the currently authenticated user (sidebar use)
 */
export async function fetchMyPermissions(): Promise<OwnPermissions> {
  try {
    const response = await api.get<{ data: OwnPermissions }>('personnel/permissions/me');
    return response.data;
  } catch (error) {
    // No response at all is not an answer about permissions. Caching the
    // fallback below for it collapsed the sidebar to Dashboard and Notes —
    // even for a super admin — whenever the connection dropped, and kept it
    // that way after reconnecting. Rethrown, the query stays unresolved and
    // refetches once the connection is back.
    if (isNetworkFailure(error)) throw error;
    logger.error('[API] Failed to fetch current user permissions', error);
    // Fail-open for super admin detection; fail-closed for modules
    return { personnelId: '', modules: {}, updatedAt: '', updatedBy: '', isSuperAdmin: false };
  }
}

/**
 * Fetch all permissions (admin personnel table summary use)
 */
export async function fetchAllPermissions(): Promise<PermissionSet[]> {
  try {
    const response = await api.get<{ data: PermissionSet[] }>('personnel/permissions/all');
    return response.data || [];
  } catch (error) {
    logger.error('[API] Failed to fetch all permissions', error);
    throw error; // An empty list would read as "No access" for everyone.
  }
}

/**
 * Raw permission audit entry from the server
 */
export interface PermissionChange {
  module: string;
  type: 'access_granted' | 'access_revoked' | 'capability_added' | 'capability_removed';
  capability?: string;
}

export interface PermissionAuditEntry {
  id: string;
  timestamp: string;
  targetPersonnelId: string;
  changedByPersonnelId: string;
  action: string;
  changes: PermissionChange[];
}

/**
 * Fetch permission audit trail for a specific personnel member
 */
export async function fetchPermissionAudit(personnelId: string): Promise<PermissionAuditEntry[]> {
  try {
    const response = await api.get<{ data: PermissionAuditEntry[] }>(
      `personnel/audit/permissions/${personnelId}`,
    );
    return response.data || [];
  } catch (error) {
    logger.error('[API] Failed to fetch permission audit trail', error);
    throw error; // An empty history would read as "never changed".
  }
}

/**
 * Backfill role result detail from the server
 */
interface BackfillRoleDetail {
  id: string;
  email: string;
  kvRole: string;
  authRole: string | undefined;
  /** What the server takes this person for today. */
  serverRole?: string;
  action: 'updated' | 'skipped' | 'error';
  reason?: string;
}

/**
 * Result shape from the backfill-roles maintenance endpoint
 */
export interface BackfillRolesResult {
  dryRun: boolean;
  totalPersonnel: number;
  checked: number;
  updated: number;
  skipped: number;
  errors: number;
  details: BackfillRoleDetail[];
}

/**
 * Run the backfill-roles maintenance operation.
 *
 * Ensures every personnel KV profile has a matching user_metadata.role
 * on the Supabase Auth record.  Defaults to dry-run mode (no writes).
 *
 * Requires super_admin role.
 */
export async function backfillAuthRoles(dryRun = true): Promise<BackfillRolesResult> {
  try {
    const response = await api.post<{ success: boolean } & BackfillRolesResult>(
      'personnel/maintenance/backfill-roles',
      { dryRun },
    );
    return response as unknown as BackfillRolesResult;
  } catch (error) {
    logger.error('[API] Failed to run backfill-roles maintenance', error, { dryRun });
    throw error;
  }
}

export const personnelApi = {
  // Personnel CRUD
  fetch: fetchPersonnel,
  fetchById: fetchPersonnelById,
  invite: invitePersonnel,
  createAccount: createPersonnelAccount,
  resendInvite: resendPersonnelInvite,
  cancelInvite: cancelPersonnelInvite,
  update: updatePersonnel,
  delete: deletePersonnel,
  suspendAccess: suspendPersonnelAccess,
  restoreAccess: restorePersonnelAccess,
  sendPasswordReset: sendPersonnelPasswordReset,
  reassignClients: reassignPersonnelClients,
  uploadDocument: uploadPersonnelDocument,
  documentUrl: fetchPersonnelDocumentUrl,

  // Personnel clients
  fetchClients: fetchPersonnelClients,

  // Personnel documents
  addDocument: addPersonnelDocument,

  // Super admin
  fetchSuperAdmin: fetchSuperAdminProfile,
  updateSuperAdmin: updateSuperAdminProfile,

  // Permissions
  fetchPermissions,
  updatePermissions,
  fetchMyPermissions,
  fetchAllPermissions,

  // Audit
  fetchPermissionAudit,

  // Maintenance
  backfillAuthRoles,
};

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Normalise a personnel record coming from the server.
 * The KV store may not have a computed `name` field, so we derive it
 * from firstName/lastName if missing.
 */
function normalisePersonnel(p: Partial<Personnel> & Record<string, unknown>): Personnel {
  // Identity fields: trimmed text, or absent. The server leaves them out for a
  // caller who may not see them, and that must stay "absent", not "empty".
  const identity: Pick<Personnel, 'idNumber' | 'passportNumber' | 'dateOfBirth' | 'nationality'> =
    {};
  const idNumber = identityText(p.idNumber).replace(/\s+/g, '');
  if (idNumber) identity.idNumber = idNumber;
  const passportNumber = identityText(p.passportNumber);
  if (passportNumber) identity.passportNumber = passportNumber;
  // A date saved with a time keeps only its day.
  const dateOfBirth = identityText(p.dateOfBirth).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) identity.dateOfBirth = dateOfBirth;
  const nationality = identityText(p.nationality);
  if (nationality) identity.nationality = nationality;

  const {
    idNumber: _idNumber,
    passportNumber: _passportNumber,
    dateOfBirth: _dateOfBirth,
    nationality: _nationality,
    ...rest
  } = p;
  return {
    ...rest,
    ...identity,
    name:
      (p.name as string) ||
      `${p.firstName || ''} ${p.lastName || ''}`.trim() ||
      (p.email as string) ||
      'Unknown',
    firstName: p.firstName || '',
    lastName: p.lastName || '',
    phone: p.phone || '',
    commissionSplit: p.commissionSplit ?? 0,
  } as Personnel;
}

const identityText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
