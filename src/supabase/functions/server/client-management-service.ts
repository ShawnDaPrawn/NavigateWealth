/**
 * Client Management Module - Service Layer
 *
 * Business logic for client management
 */

import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { NotFoundError } from './error.middleware.ts';
import type {
  Client,
  ClientFilters,
  ClientProfile,
  ClientSecurity,
  PaginatedClientResponse,
  GroupMatcherData,
  CommunicationRecord,
} from './client-management-types.ts';
import {
  shouldIncludeInClientManagement,
  shouldLoadClientManagementProfile,
} from './client-management-visibility.ts';
import { listAllAuthUsers } from './auth-admin-list-users.ts';
import {
  normalizeEmail,
  readSharedEmailLink,
  resolveContactEmail,
} from './client-email-identity.ts';
import { autoSubscribeClient, removeSubscriberByEmail } from './newsletter-service.ts';
import {
  applyClientName,
  resolveClientFirstName,
  resolveClientLastName,
} from './client-display-name.ts';
import { mgetBatched } from './kv-batch.ts';
import { EMAIL_PREVIEW_LENGTH, listDeliveriesForClient } from './email-delivery-log.ts';
import {
  emailKindLabel,
  isSensitiveEmailKind,
  KINDS_IN_CAMPAIGN_HISTORY,
} from '../../../shared/email/emailKinds.ts';

const log = createModuleLogger('clients-service');

// Helper to create Supabase client
function createServiceClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
}

export class ClientsService {
  /**
   * Convert client data to group matcher format
   * Handles both flat and nested profile structures
   */
  private clientToMatcherFormat(client: Client): GroupMatcherData {
    const profile = client.profile || ({} as ClientProfile);

    // Extract fields - try flat first, then nested
    const pi = profile.personalInformation as Record<string, unknown> | undefined;
    const ei = profile.employmentInformation as Record<string, unknown> | undefined;
    const fi = profile.financialInformation as Record<string, unknown> | undefined;
    const ai = (profile as Record<string, unknown>).additionalInformation as
      Record<string, unknown> | undefined;
    const gender = profile.gender || pi?.gender;
    const nationality = profile.nationality || pi?.nationality;
    const maritalStatus = profile.maritalStatus || pi?.maritalStatus;
    const dateOfBirth = profile.dateOfBirth || pi?.dateOfBirth;
    const occupation = profile.occupation || ei?.occupation;
    const employmentStatus = profile.employmentStatus || ei?.status || ei?.employmentStatus;
    const grossIncome = profile.grossIncome || pi?.grossIncome;
    const netIncome = profile.netIncome || pi?.netIncome;
    const netWorth = profile.netWorth || fi?.netWorth;
    const dependants = profile.dependants || ai?.dependants;
    const retirementAge = profile.retirementAge || ai?.retirementAge;

    return {
      id: client.id,
      gender,
      country: nationality,
      maritalStatus,
      dateOfBirth,
      occupation,
      employmentStatus,
      income: grossIncome || netIncome,
      netWorth,
      dependants,
      retirementAge,
      age: dateOfBirth
        ? Math.floor(
            (Date.now() - new Date(dateOfBirth as string).getTime()) /
              (365.25 * 24 * 60 * 60 * 1000),
          )
        : undefined,
      productIds: (profile.productIds as unknown[] | undefined) || [],
    };
  }

  /**
   * Trigger group membership recalculation
   * Excludes deleted and suspended clients — they should not be in
   * communication groups.
   */
  private async triggerGroupRecalculation(): Promise<void> {
    try {
      log.info('Triggering group membership recalculation');
      // Use the communication-repo's fetchMatcherClients which properly
      // fetches policies for product filter matching
      const { fetchMatcherClients, recalculateAllGroupMemberships } =
        await import('./communication-repo.ts');
      const matcherClients = await fetchMatcherClients();
      await recalculateAllGroupMemberships(matcherClients);
      log.success('Group memberships recalculated', {
        activeClients: matcherClients.length,
      });
    } catch (error) {
      log.error('Failed to recalculate group memberships', error as Error);
      // Don't throw - group recalculation is a background task
    }
  }

  /**
   * Get all clients with profiles
   *
   * Returns ALL clients (including deleted/suspended) for admin visibility.
   * The `deleted`, `suspended`, and `accountStatus` fields are exposed so
   * the frontend can show status indicators and apply client-side filters.
   */
  async getAllClients(filters?: Partial<ClientFilters>): Promise<Client[]> {
    log.info('Getting all clients', { filters });

    const supabase = createServiceClient();

    let usersRaw: unknown[];
    try {
      usersRaw = await listAllAuthUsers(supabase);
    } catch (err) {
      log.error('Failed to fetch users', err as Error);
      throw new Error('Failed to fetch clients', { cause: err });
    }

    const users = usersRaw.filter(
      (
        u,
      ): u is {
        id: string;
        email?: string;
        user_metadata?: Record<string, unknown>;
        created_at?: string;
      } => typeof u === 'object' && u !== null && 'id' in u,
    );

    // ── Personnel exclusion ─────────────────────────────────────────
    const personnelProfiles = await kv.getByPrefix('personnel:profile:');
    const personnelIds = new Set<string>(
      personnelProfiles.map((p: Record<string, unknown>) => p.id as string).filter(Boolean),
    );

    // Filter out personnel users before the expensive per-user KV reads
    const clientUsers = users.filter((user) =>
      shouldLoadClientManagementProfile(user, personnelIds),
    );

    log.info('Personnel filtered from client list', {
      totalAuthUsers: users.length,
      personnelExcluded: users.length - clientUsers.length,
      clientsToProcess: clientUsers.length,
    });

    // ── Batched KV reads ────────────────────────────────────────────────
    // This used to do three awaited `kv.get`s PER CLIENT — profile, then the
    // application that profile names, then security — which is 3N round trips,
    // each one opening its own Postgres client. /admin/stats calls this just to
    // count clients, and the admin dashboard blocks its first paint on that
    // call, so the per-client fan-out was the dominant cost of loading the
    // page. The same reads now go out as three batches, and the application
    // batch still waits for the profiles because it is keyed off them.
    const profiles = await mgetBatched<ClientProfile>(
      clientUsers.map((user) => `user_profile:${user.id}:personal_info`),
    );

    const applicationIds = profiles.map(
      (profile) => profile?.applicationId ?? profile?.application_id,
    );
    const uniqueApplicationIds = [...new Set(applicationIds.filter(Boolean))] as string[];

    const [applicationRows, securityRows] = await Promise.all([
      mgetBatched<{ status?: string }>(uniqueApplicationIds.map((id) => `application:${id}`)),
      // `deleted` is written by the client-deletion flow but is not on
      // ClientSecurity; the status columns below still read it.
      mgetBatched<ClientSecurity & { deleted?: boolean }>(
        clientUsers.map((user) => `security:${user.id}`),
      ),
    ]);

    const applicationsById = new Map(
      uniqueApplicationIds.map((id, idx) => [id, applicationRows[idx] ?? null]),
    );

    // Enhance users with profile data
    const enhancedUsers = clientUsers.map((user, index) => {
      try {
        // `?? null` keeps the serialised shape identical to the per-client
        // `kv.get` this replaced, which returned null rather than undefined for
        // a client with no profile row.
        const profile = profiles[index] ?? null;

        const appId = applicationIds[index];
        const application = appId ? (applicationsById.get(appId) ?? null) : null;

        const security = securityRows[index];

        // `user_metadata` is a bag of `unknown`; read it as the strings these
        // fields have always been so the merges below stay string-typed.
        const metadata = (user.user_metadata ?? {}) as Record<string, string | undefined>;

        const signInEmail = normalizeEmail(user.email);
        const contactEmail = resolveContactEmail(user.email, profile);

        return {
          id: user.id,
          // The address to WRITE to, which is the auth email for every client
          // that owns its mailbox and the guardian's address for one that does
          // not. Everything downstream — campaigns, the newsletter audience,
          // birthday greetings — reads `client.email`, so resolving it here is
          // what keeps a linked minor's mail going to a real inbox instead of
          // to her derived sign-in alias.
          email: contactEmail,
          /** The login identity. Differs from `email` only for linked clients. */
          signInEmail,
          emailIsShared: contactEmail !== signInEmail,
          // The PROFILE first, `user_metadata` last — the same order every
          // other read now uses. This was inverted, so an admin who corrected a
          // name on the profile still saw the old one in this list: auth
          // metadata is written once at signup and nothing corrects it.
          firstName: resolveClientFirstName(profile, metadata),
          lastName: resolveClientLastName(profile, metadata),
          createdAt: user.created_at,
          accountType: metadata.accountType || 'personal',
          applicationStatus: application?.status || metadata.applicationStatus || 'none',
          suspended: security?.suspended || false,
          deleted: security?.deleted || false,
          accountStatus: profile?.accountStatus,
          role: metadata.role || 'client',
          profile,
          application,
        };
      } catch (err) {
        log.error('Error fetching client data', err as Error, { userId: user.id });
        return {
          id: user.id,
          email: normalizeEmail(user.email),
          signInEmail: normalizeEmail(user.email),
          emailIsShared: false,
          firstName: '',
          lastName: '',
          createdAt: user.created_at,
          accountType: 'personal',
          applicationStatus: 'unknown',
          suspended: false,
          deleted: false,
          accountStatus: undefined,
          role: 'client',
        };
      }
    });

    // Apply filters
    let filteredClients = enhancedUsers.filter((client) =>
      shouldIncludeInClientManagement({
        user: {
          id: client.id,
          // The sign-in email, not the contact one: this gate asks whether the
          // AUTH IDENTITY is the super admin's, and a linked client's contact
          // address belongs to somebody else by construction.
          email: client.signInEmail || undefined,
          user_metadata: {
            role: client.role,
            accountStatus: client.accountStatus,
            applicationStatus: client.applicationStatus,
          },
        },
        personnelIds,
        profile: client.profile as Record<string, unknown> | undefined,
        applicationStatus: client.applicationStatus,
      }),
    );

    if (filters?.status) {
      filteredClients = filteredClients.filter((c) => c.applicationStatus === filters.status);
    }

    if (filters?.accountType) {
      filteredClients = filteredClients.filter((c) => c.accountType === filters.accountType);
    }

    if (filters?.search) {
      const search = filters.search.toLowerCase();
      filteredClients = filteredClients.filter(
        (c) =>
          (c.email ?? '').toLowerCase().includes(search) ||
          // Also match the login identity, so searching a shared mailbox finds
          // both the owner and the household members linked off it.
          (c.signInEmail ?? '').toLowerCase().includes(search) ||
          c.firstName?.toLowerCase().includes(search) ||
          c.lastName?.toLowerCase().includes(search),
      );
    }

    return filteredClients as unknown as Client[];
  }

  /**
   * Get paginated clients with profiles
   *
   * Wraps getAllClients with server-side pagination to reduce payload
   * size. The full dataset is still fetched and filtered server-side
   * (Supabase Auth doesn't support metadata-based queries), but only
   * the requested page is returned to the frontend.
   */
  async getClientsPaginated(filters?: Partial<ClientFilters>): Promise<PaginatedClientResponse> {
    const page = Math.max(1, filters?.page ?? 1);
    const perPage = Math.min(100, Math.max(1, filters?.perPage ?? 50));

    // Fetch and filter the full dataset
    const allClients = await this.getAllClients(filters);

    const total = allClients.length;
    const totalPages = Math.ceil(total / perPage);
    const offset = (page - 1) * perPage;
    const clients = allClients.slice(offset, offset + perPage);

    return { clients, total, page, perPage, totalPages };
  }

  /**
   * Get client by ID
   */
  async getClientById(clientId: string): Promise<Client> {
    const supabase = createServiceClient();

    const {
      data: { user },
      error,
    } = await supabase.auth.admin.getUserById(clientId);

    if (error || !user) {
      throw new NotFoundError('Client not found');
    }

    // Get profile
    const profile = await kv.get(`user_profile:${clientId}:personal_info`);

    // Get application
    let application = null;
    const appId = profile?.applicationId || profile?.application_id;
    if (appId) {
      application = await kv.get(`application:${appId}`);
    }

    // Get security status
    const security = await kv.get(`security:${clientId}`);

    // Same split as getAllClients — a single fetch must not disagree with the
    // list about where a client's mail goes.
    const signInEmail = normalizeEmail(user.email);
    const contactEmail = resolveContactEmail(user.email, profile);

    return {
      id: user.id,
      email: contactEmail,
      signInEmail,
      emailIsShared: contactEmail !== signInEmail,
      // Same precedence as the list above; a single fetch must not disagree
      // with it about what the client is called.
      firstName: resolveClientFirstName(profile, user.user_metadata),
      lastName: resolveClientLastName(profile, user.user_metadata),
      createdAt: user.created_at,
      accountType: user.user_metadata?.accountType || 'personal',
      applicationStatus: application?.status || user.user_metadata?.applicationStatus || 'none',
      suspended: security?.suspended || false,
      deleted: security?.deleted || false,
      accountStatus: profile?.accountStatus,
      role: user.user_metadata?.role || 'client',
      profile,
      application,
    };
  }

  /**
   * Update client
   */
  async updateClient(clientId: string, updates: Partial<Client>): Promise<Client> {
    const supabase = createServiceClient();

    // Update user metadata in Supabase Auth
    if (updates.firstName || updates.lastName || updates.accountType) {
      await supabase.auth.admin.updateUserById(clientId, {
        user_metadata: {
          firstName: updates.firstName,
          surname: updates.lastName,
          accountType: updates.accountType,
        },
      });
    }

    // Update profile in KV.
    //
    // A profile payload is a wholesale replacement, so `sharedEmail` has to be
    // carried over explicitly: it is what routes a linked client's mail to their
    // guardian's real inbox, and losing it would silently redirect every future
    // message to a derived alias — a failure nobody notices until a client says
    // they never received something.
    //
    // A NAME CHANGE IS WRITTEN HERE TOO, not only to auth metadata above. The
    // profile is what every display and every outbound email now reads first, so
    // a rename that landed only in `user_metadata` would appear to succeed and
    // change nothing anybody sees.
    const renaming = Boolean(updates.firstName || updates.lastName);

    if (updates.profile || renaming) {
      const profileKey = `user_profile:${clientId}:personal_info`;
      const existing = await kv.get(profileKey);
      const link = readSharedEmailLink(existing);

      const base = updates.profile
        ? {
            ...updates.profile,
            ...(link && !readSharedEmailLink(updates.profile as Record<string, unknown>)
              ? { sharedEmail: link }
              : {}),
          }
        : { ...((existing as Record<string, unknown> | null) ?? {}) };

      await kv.set(
        profileKey,
        applyClientName(base as Record<string, unknown>, {
          firstName: updates.firstName,
          lastName: updates.lastName,
        }),
      );
    }

    log.success('Client updated', { clientId });

    // Trigger group recalculation in background
    this.triggerGroupRecalculation().catch((err) =>
      log.error('Background group recalculation failed', err),
    );

    return this.getClientById(clientId);
  }

  /**
   * Delete client (soft delete by marking as inactive)
   * Sets security.deleted flag AND updates accountStatus on the profile
   * so all consumers (search, listings, etc.) can filter without cross-referencing.
   *
   * Per Guidelines §12.3: Multi-entry consistency is non-negotiable.
   * Both security and profile KV entries must be updated together.
   */
  async deleteClient(clientId: string): Promise<void> {
    // Read both entries before writing either
    const security = (await kv.get(`security:${clientId}`)) || {};
    const profileKey = `user_profile:${clientId}:personal_info`;
    const profile = await kv.get(profileKey);

    // Stash previous accountStatus for potential reinstatement
    if (profile?.accountStatus && profile.accountStatus !== 'closed') {
      security.previousAccountStatus = profile.accountStatus;
    }

    // Mark as deleted + suspended in security store
    security.deleted = true;
    security.suspended = true;
    security.deletedAt = new Date().toISOString();

    // Update profile accountStatus to closed
    if (profile) {
      profile.accountStatus = 'closed';
      profile.updatedAt = new Date().toISOString();
    }

    // Write both entries together (multi-entry consistency)
    await Promise.all([
      kv.set(`security:${clientId}`, security),
      profile ? kv.set(profileKey, profile) : Promise.resolve(),
    ]);

    // ── Cascade-deprecate all applications belonging to a client.
    // Applications are keyed as `application:{applicationId}` with a `user_id`
    // field linking to the client. This method scans all applications, finds
    // those matching the clientId, and marks them as deprecated so they no
    // longer appear in active listings.
    //
    // Per Guidelines §12.3: downstream data must reflect the entity's
    // lifecycle state.
    await this.cascadeDeprecateApplications(clientId, 'Client soft-deleted');

    // Auto-unsubscribe from newsletter (fire-and-forget, §12.3)
    this.syncNewsletterState(clientId, profile, 'delete').catch((err) =>
      log.error('Newsletter sync failed during client deletion', err),
    );

    log.warn('Client deleted (soft)', { clientId });
  }

  /**
   * Close client account (soft-delete with full audit trail)
   *
   * Per Guidelines §12.3 — Client Lifecycle Management:
   *   Active → Closed (soft-delete)
   *   Suspended → Closed (soft-delete)
   *
   * Sets deleted: true and suspended: true on the security entry.
   * Sets accountStatus: 'closed' on the profile entry.
   * Auth account is NOT removed (compliance retention).
   * Both entries updated atomically.
   */
  async closeAccount(
    clientId: string,
    adminUserId: string,
    reason: string,
  ): Promise<{ success: boolean; message: string }> {
    // Read both entries before writing either
    const security = (await kv.get(`security:${clientId}`)) || {};
    const profileKey = `user_profile:${clientId}:personal_info`;
    const profile = await kv.get(profileKey);

    // Guard: already closed
    if (security.deleted) {
      return { success: false, message: 'Account is already closed' };
    }

    // Stash previous accountStatus for reinstatement
    if (profile?.accountStatus && profile.accountStatus !== 'closed') {
      security.previousAccountStatus = profile.accountStatus;
    }
    // Also stash whether the account was suspended before closure
    security.wasSuspendedBeforeClosure = !!security.suspended;

    // Mark as closed
    security.deleted = true;
    security.suspended = true;
    security.deletedAt = new Date().toISOString();
    security.closedBy = adminUserId;
    security.closureReason = reason;

    // Update profile
    if (profile) {
      profile.accountStatus = 'closed';
      profile.updatedAt = new Date().toISOString();
    }

    // Write both entries together (multi-entry consistency §12.3)
    await Promise.all([
      kv.set(`security:${clientId}`, security),
      profile ? kv.set(profileKey, profile) : Promise.resolve(),
    ]);

    log.warn('Client account closed', { clientId, adminUserId, reason });

    // Cascade-deprecate applications — closed clients' applications
    // should not appear in active listings
    await this.cascadeDeprecateApplications(clientId, `Account closed: ${reason}`);

    // Trigger group recalculation — closed clients must be excluded
    this.triggerGroupRecalculation().catch((err) =>
      log.error('Background group recalculation failed after account closure', err),
    );

    // Auto-unsubscribe from newsletter (fire-and-forget, §12.3)
    this.syncNewsletterState(clientId, profile, 'close').catch((err) =>
      log.error('Newsletter sync failed during account closure', err),
    );

    return { success: true, message: 'Account closed successfully' };
  }

  /**
   * Reinstate a closed client account
   *
   * Reverses a soft-delete: clears deleted flag, restores previous
   * accountStatus, and optionally clears suspension if the account
   * was not suspended before closure.
   *
   * Per Guidelines §12.3: Both security and profile entries must be
   * updated together.
   */
  async reinstateAccount(
    clientId: string,
    adminUserId: string,
    note?: string,
  ): Promise<{ success: boolean; message: string }> {
    // Read both entries
    const security = (await kv.get(`security:${clientId}`)) || {};
    const profileKey = `user_profile:${clientId}:personal_info`;
    const profile = await kv.get(profileKey);

    // Guard: not closed
    if (!security.deleted) {
      return { success: false, message: 'Account is not closed — nothing to reinstate' };
    }

    // Determine what accountStatus to restore
    const previousStatus = security.previousAccountStatus || 'approved';
    const wasSuspendedBefore = security.wasSuspendedBeforeClosure === true;

    // Clear closure flags
    security.deleted = false;
    security.reinstatedAt = new Date().toISOString();
    security.reinstatedBy = adminUserId;
    if (note) security.reinstatementNote = note;

    // If the account was NOT suspended before closure, also clear suspension
    if (!wasSuspendedBefore) {
      security.suspended = false;
      delete security.reason;
      delete security.suspendedAt;
      delete security.suspendedBy;
    }
    // Clean up closure metadata (keep for audit trail)
    delete security.previousAccountStatus;
    delete security.wasSuspendedBeforeClosure;

    // Restore profile accountStatus
    if (profile) {
      profile.accountStatus = wasSuspendedBefore ? 'suspended' : previousStatus;
      profile.updatedAt = new Date().toISOString();
    }

    // Write both entries together (multi-entry consistency §12.3)
    await Promise.all([
      kv.set(`security:${clientId}`, security),
      profile ? kv.set(profileKey, profile) : Promise.resolve(),
    ]);

    log.success('Client account reinstated', {
      clientId,
      adminUserId,
      restoredStatus: previousStatus,
    });

    // Trigger group recalculation — reinstated client may rejoin groups
    this.triggerGroupRecalculation().catch((err) =>
      log.error('Background group recalculation failed after account reinstatement', err),
    );

    // Re-subscribe to newsletter on reinstatement (fire-and-forget, §12.3)
    this.syncNewsletterState(clientId, profile, 'reinstate').catch((err) =>
      log.error('Newsletter sync failed during account reinstatement', err),
    );

    return { success: true, message: 'Account reinstated successfully' };
  }

  /**
   * Get client profile
   */
  async getClientProfile(clientId: string): Promise<ClientProfile | null> {
    const profile = await kv.get(`user_profile:${clientId}:personal_info`);
    return profile || null;
  }

  /**
   * Update client profile
   */
  async updateClientProfile(
    clientId: string,
    profileData: Partial<ClientProfile>,
  ): Promise<ClientProfile> {
    const profile = (await kv.get(`user_profile:${clientId}:personal_info`)) || {};

    Object.assign(profile, profileData);
    profile.updatedAt = new Date().toISOString();

    await kv.set(`user_profile:${clientId}:personal_info`, profile);

    log.success('Client profile updated', { clientId });

    // Trigger group recalculation in background
    this.triggerGroupRecalculation().catch((err) =>
      log.error('Background group recalculation failed', err),
    );

    return profile;
  }

  /**
   * Get client documents
   */
  async getClientDocuments(clientId: string): Promise<unknown[]> {
    const documents = await kv.getByPrefix(`document:${clientId}:`);
    return documents || [];
  }

  /**
   * Get client communication history
   */
  async getClientCommunication(clientId: string): Promise<CommunicationRecord[]> {
    const logged = ((await kv.getByPrefix(`communication_log:${clientId}:`)) ||
      []) as CommunicationRecord[];
    const communications = [...logged, ...(await this.getClientEmailDeliveries(clientId))];

    if (communications.length === 0) {
      return [];
    }

    // Sort by created date (newest first)
    communications.sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
    );

    return communications;
  }

  /**
   * Every other email the platform sent this client — birthday greetings,
   * newsletters, article notifications, e-sign, account security — from the
   * email delivery log, shaped like the profile's own communication rows.
   *
   * Individual messages and campaign fan-outs are left out: they already have
   * a `communication_log` row each. Rows are read-only (`automated: true`);
   * the delete action on the profile does not apply to them.
   *
   * Best effort: if the auth lookup or the log fails, the profile still shows
   * its own rows.
   */
  private async getClientEmailDeliveries(clientId: string): Promise<CommunicationRecord[]> {
    try {
      const { data } = await createServiceClient().auth.admin.getUserById(clientId);
      const rows = await listDeliveriesForClient(clientId, data?.user?.email);
      return rows
        .filter((r) => !(KINDS_IN_CAMPAIGN_HISTORY as readonly string[]).includes(r.kind))
        .map((r) => ({
          id: `delivery:${r.id}`,
          subject: r.subject,
          category: emailKindLabel(r.kind),
          created_at: r.createdAt,
          read: true,
          sender_name: 'Navigate Wealth (automated)',
          sent_via_email: r.status === 'sent',
          email_status: r.status,
          ...(r.error ? { email_error: r.error } : {}),
          automated: true,
          email_kind: r.kind,
          // The log keeps a plain-text preview, not the email itself: what the
          // profile can show of an automated email's content.
          preview: r.preview,
          preview_truncated: !!r.preview && r.preview.length >= EMAIL_PREVIEW_LENGTH,
          preview_withheld: isSensitiveEmailKind(r.kind),
        }));
    } catch (error) {
      log.error('Could not read the email delivery log for a client', error as Error, {
        clientId,
      });
      return [];
    }
  }

  /**
   * Get client security status
   */
  async getClientSecurity(clientId: string): Promise<ClientSecurity> {
    const security = (await kv.get(`security:${clientId}`)) || {};

    return {
      suspended: security.suspended || false,
      suspendedAt: security.suspendedAt,
      suspendedBy: security.suspendedBy,
      suspensionReason: security.reason,
      twoFactorEnabled: security.twoFactorEnabled || false,
      last2faVerifiedAt: security.last2faVerifiedAt,
    };
  }

  /**
   * Suspend client account
   * Sets security.suspended flag AND updates accountStatus on the profile.
   *
   * Per Guidelines §12.3: Multi-entry consistency is non-negotiable.
   * Both security and profile KV entries must be updated together.
   */
  async suspendClient(clientId: string, adminUserId: string, reason: string) {
    // Read both entries before writing either
    const security = (await kv.get(`security:${clientId}`)) || {};
    const profileKey = `user_profile:${clientId}:personal_info`;
    const profile = await kv.get(profileKey);

    // Preserve the previous accountStatus so it can be restored on unsuspend
    if (profile?.accountStatus && profile.accountStatus !== 'suspended') {
      security.previousAccountStatus = profile.accountStatus;
    }

    // Mark as suspended in security store
    security.suspended = true;
    security.suspendedAt = new Date().toISOString();
    security.suspendedBy = adminUserId;
    security.reason = reason;

    // Update profile accountStatus to suspended
    if (profile) {
      profile.accountStatus = 'suspended';
      profile.updatedAt = new Date().toISOString();
    }

    // Write both entries together (multi-entry consistency §12.3)
    await Promise.all([
      kv.set(`security:${clientId}`, security),
      profile ? kv.set(profileKey, profile) : Promise.resolve(),
    ]);

    log.warn('Client suspended', { clientId, adminUserId, reason });

    return {
      success: true,
      message: 'Client account suspended',
    };
  }

  /**
   * Unsuspend client account
   * Clears security.suspended flag AND restores accountStatus on the profile.
   *
   * Per Guidelines §12.3: Multi-entry consistency is non-negotiable.
   * Both security and profile KV entries must be updated together.
   */
  async unsuspendClient(clientId: string, adminUserId: string) {
    // Read both entries before writing either
    const security = (await kv.get(`security:${clientId}`)) || {};
    const profileKey = `user_profile:${clientId}:personal_info`;
    const profile = await kv.get(profileKey);

    const previousStatus = security.previousAccountStatus || 'approved';

    security.suspended = false;
    security.unsuspendedAt = new Date().toISOString();
    security.unsuspendedBy = adminUserId;
    delete security.reason;
    delete security.previousAccountStatus;

    // Restore the previous accountStatus on the profile
    if (profile) {
      profile.accountStatus = previousStatus;
      profile.updatedAt = new Date().toISOString();
    }

    // Write both entries together (multi-entry consistency §12.3)
    await Promise.all([
      kv.set(`security:${clientId}`, security),
      profile ? kv.set(profileKey, profile) : Promise.resolve(),
    ]);

    log.success('Client unsuspended', { clientId, adminUserId });

    return {
      success: true,
      message: 'Client account unsuspended',
    };
  }

  /**
   * Sync newsletter subscription state with client lifecycle events.
   *
   * Per Guidelines §12.3: downstream data (newsletter subscriptions) must
   * reflect the entity's lifecycle state.  Operations are fire-and-forget;
   * newsletter sync must never block or fail the parent operation.
   */
  private async syncNewsletterState(
    clientId: string,
    profile: Record<string, unknown> | null,
    action: 'delete' | 'close' | 'reinstate',
  ): Promise<void> {
    try {
      const personalInfo = profile?.personalInformation as Record<string, unknown> | undefined;
      const contactDetails = profile?.contactDetails as Record<string, unknown> | undefined;
      const email = (
        (profile?.email as string | undefined) ||
        (personalInfo?.email as string | undefined) ||
        (contactDetails?.email as string | undefined)
      )
        ?.trim()
        .toLowerCase();

      if (!email) {
        log.warn('No email found on profile, skipping newsletter sync', { clientId, action });
        return;
      }

      if (action === 'delete' || action === 'close') {
        const result = await removeSubscriberByEmail(email);
        log.info('Newsletter subscription synced on client lifecycle event', {
          clientId,
          action,
          email,
          result,
        });
      } else if (action === 'reinstate') {
        const firstName = (
          (personalInfo?.firstName as string | undefined) ||
          (profile?.firstName as string | undefined) ||
          ''
        ).trim();
        const surname = (
          (personalInfo?.lastName as string | undefined) ||
          (profile?.lastName as string | undefined) ||
          (profile?.surname as string | undefined) ||
          ''
        ).trim();
        await autoSubscribeClient(email, firstName, surname);
        log.info('Newsletter subscription synced on reinstatement', { clientId, email });
      }
    } catch (err) {
      log.error('Failed to sync newsletter state', { clientId, action, err });
      // Non-blocking: newsletter sync failure must not prevent client lifecycle operations
    }
  }

  /**
   * Cascade-deprecate all applications belonging to a client.
   *
   * Applications are keyed as `application:{applicationId}` with a `user_id`
   * field linking to the client. This method scans all applications, finds
   * those matching the clientId, and marks them as deprecated so they no
   * longer appear in active listings.
   *
   * Per Guidelines §12.3: downstream data must reflect the entity's
   * lifecycle state.
   */
  private async cascadeDeprecateApplications(clientId: string, reason: string): Promise<void> {
    try {
      const allApplications = await kv.getByPrefix('application:');
      if (!allApplications || allApplications.length === 0) return;

      const clientApps = allApplications.filter(
        (app: Record<string, unknown>) => app.user_id === clientId && app.deprecated !== true,
      );

      if (clientApps.length === 0) return;

      const now = new Date().toISOString();
      await Promise.all(
        clientApps.map((app: Record<string, unknown>) =>
          kv.set(`application:${app.id}`, {
            ...app,
            deprecated: true,
            deprecated_at: now,
            deprecated_reason: reason,
          }),
        ),
      );

      log.info('Cascade-deprecated applications for deleted client', {
        clientId,
        count: clientApps.length,
        reason,
      });
    } catch (err) {
      // Non-blocking: application cleanup failure should not prevent client deletion
      log.error('Failed to cascade-deprecate applications for client', { clientId, err });
    }
  }
}
