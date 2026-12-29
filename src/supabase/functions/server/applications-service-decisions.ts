/**
 * Approving, declining, and amending applications.
 * One slice of the admin applications service — the AdminApplicationsService
 * facade in applications-service.ts binds these as its static methods.
 */
import * as kv from './kv_store.tsx';
import {
  sendClientApprovalEmail,
  sendClientDeclineEmail,
  sendAdminApprovalNotification,
  sendAdminOnboardedWelcomeEmail,
} from './email-service.ts';
import {
  canApproveApplication,
  canDeclineApplication,
  extractApprovalEmailData,
  extractDeclineEmailData,
  extractAdminNotificationData,
  buildApprovalMetadata,
  buildDeclineMetadata,
  buildClientProfileFromApplication,
} from './application-utils.ts';
import { AdminClientOnboardingService } from './admin-client-onboarding-service.ts';
import { resolveAdminDisplayName } from './communication-service-helpers.ts';
import { resolveContactEmail, withAddress } from './client-email-identity.ts';
import { ERROR_MESSAGES } from './constants.ts';

import { createModuleLogger } from './stderr-logger.ts';
import {
  answersToCopy,
  applicationAsProfile,
  mergeProfileOnApproval,
  syncApplicationToProfile,
} from './profile-application-sync.ts';
import type { AmendmentRecord } from './applications-types.ts';
import {
  createServiceClient,
  sendEmailSafely,
  updateUserMetadataSafely,
  verifyUserExists,
} from './applications-service-helpers.ts';

const log = createModuleLogger('admin-applications-service');

/**
 * Store a decision and the client profile that goes with it, or neither.
 *
 * The application is written only while it still has the status that was
 * checked, so two admins cannot both decide it. If the profile then cannot be
 * saved the application goes back as it was: a decided application cannot be
 * decided again, so the client would be stuck between the two records.
 */
async function recordDecision(
  applicationId: string,
  before: Record<string, unknown>,
  decided: Record<string, unknown> & { status: string },
  profile: Record<string, unknown> | null,
): Promise<void> {
  const key = `application:${applicationId}`;
  if (!(await kv.setIfFieldEquals(key, decided, 'status', String(before.status)))) {
    throw new Error(ERROR_MESSAGES.APPLICATION.INVALID_STATUS);
  }
  if (!profile) return;
  try {
    await kv.set(`user_profile:${before.user_id}:personal_info`, profile);
  } catch (error) {
    await kv.setIfFieldEquals(key, before, 'status', decided.status);
    throw error;
  }
}

/**
 * Approve an application
 */
export async function approveApplication(
  applicationId: string,
  adminUserId: string,
): Promise<{ clientEmailed: boolean }> {
  const application = await kv.get(`application:${applicationId}`);

  if (!application) {
    throw new Error(ERROR_MESSAGES.APPLICATION.NOT_FOUND);
  }

  if (!canApproveApplication(application.status)) {
    throw new Error(ERROR_MESSAGES.APPLICATION.INVALID_STATUS);
  }

  const userId = application.user_id;

  // Non-Negotiable guard: verify the user exists in Supabase Auth BEFORE
  // committing any state changes. Approving an application for a non-existent
  // user creates orphaned KV data and violates data integrity (Tier 1).
  const supabase = createServiceClient();
  const user = await verifyUserExists(supabase, userId, applicationId);

  // Populate the client profile from application data.
  // For admin-onboarded clients, the skeleton was created during onboarding —
  // Phase 3: MERGE (not overwrite) so admin edits to the profile are preserved.
  const existingProfile = await kv.get(`user_profile:${userId}:personal_info`);
  // An answer corrected on the profile whose copy failed is not undone here.
  const appData = {
    ...application.application_data,
    ...answersToCopy(existingProfile || {}, application),
  };
  let clientProfile: Record<string, unknown>;

  if (!existingProfile) {
    // No profile exists — create from scratch using application data
    clientProfile = buildClientProfileFromApplication(appData);
  } else {
    // MERGE application data into existing profile instead of overwriting,
    // preserving any enriched fields (policies, FNA results, bank accounts,
    // adviser notes, etc.) that the admin may have added while preparing the
    // client's account. Sign-up gives a self-service client a profile holding
    // only a name, an email and a phone number, so theirs is filled in here:
    // what an adviser recorded on it since then stays.
    const appProfile = applicationAsProfile(application, existingProfile);
    const selfService = application.origin !== 'admin_import';
    clientProfile = mergeProfileOnApproval(existingProfile, appProfile, selfService);
  }

  // Two addresses, and the difference matters exactly here. Supabase mints a
  // recovery link against the AUTH identity, so the link must be generated
  // for `user.email` — but a client enrolled on a household mailbox signs in
  // with a derived alias, and the mail has to reach the inbox their guardian
  // actually reads. Deliver to the resolved contact address, and leave that one
  // on the file: the application may have been given another.
  const deliverTo = resolveContactEmail(user.email, clientProfile);
  if (deliverTo) clientProfile = withAddress(clientProfile, deliverTo);

  // Non-Negotiable (§5.4, §12.3): accountStatus MUST be set on the KV profile —
  // it is the source of truth consumed by loadUserProfile / mapProfileToAppUser,
  // and without it the client is stuck on the pending page after approval.
  clientProfile.accountStatus = 'approved';
  clientProfile.applicationStatus = 'approved';
  clientProfile.role = clientProfile.role || 'client';

  await recordDecision(
    applicationId,
    application,
    {
      ...application,
      application_data: appData,
      status: 'approved',
      reviewed_at: new Date().toISOString(),
      reviewed_by: adminUserId,
    },
    clientProfile,
  );
  log.info('Application approved', { applicationId, userId });

  await updateUserMetadataSafely(supabase, userId, buildApprovalMetadata(appData));

  let clientEmailed = false;
  if (user.email) {
    const isAdminOnboarded = application.origin === 'admin_import';
    const clientName = `${appData.firstName || ''} ${appData.lastName || ''}`.trim();
    const appNumber = application.application_number || applicationId;

    if (isAdminOnboarded) {
      // Admin-onboarded client: send welcome email with password-setup link
      try {
        const resetLink = await AdminClientOnboardingService.generatePasswordResetLink(user.email);
        if (resetLink) {
          clientEmailed = await sendEmailSafely(
            () =>
              sendAdminOnboardedWelcomeEmail({
                to: deliverTo,
                clientName,
                applicationNumber: appNumber,
                passwordResetLink: resetLink,
              }),
            'admin-onboarded welcome',
          );
        }
      } catch (linkError) {
        log.warn(`Failed to generate password reset link for admin-onboarded user: ${linkError}`);
      }
    } else {
      // Self-service client: send normal approval email
      clientEmailed = await sendEmailSafely(
        () => sendClientApprovalEmail(extractApprovalEmailData(deliverTo, appData, appNumber)),
        'client approval',
      );
    }

    // Always send admin notification
    const approvedBy = await resolveAdminDisplayName(adminUserId);
    await sendEmailSafely(
      () =>
        sendAdminApprovalNotification({
          ...extractAdminNotificationData(deliverTo, appData, applicationId, approvedBy),
          applicationNumber: appNumber,
        }),
      'admin notification',
    );
  }
  return { clientEmailed };
}

/**
 * Decline an application
 */
export async function declineApplication(
  applicationId: string,
  adminUserId: string,
  reason?: string,
): Promise<{ clientEmailed: boolean }> {
  const application = await kv.get(`application:${applicationId}`);

  if (!application) {
    throw new Error(ERROR_MESSAGES.APPLICATION.NOT_FOUND);
  }

  if (!canDeclineApplication(application.status)) {
    throw new Error(ERROR_MESSAGES.APPLICATION.INVALID_STATUS);
  }

  const userId = application.user_id;
  const appData = application.application_data;

  // Non-Negotiable guard: verify the user exists in Supabase Auth BEFORE
  // committing any state changes (same rationale as approveApplication).
  const supabase = createServiceClient();
  const user = await verifyUserExists(supabase, userId, applicationId);

  // Non-Negotiable (§5.4, §12.3): Multi-entry consistency — update the KV profile's
  // accountStatus to 'declined' so the frontend routes the client correctly.
  // Without this, the KV profile retains 'submitted_for_review' and the client
  // continues to see the pending page instead of the declined page.
  const existingProfile = await kv.get(`user_profile:${userId}:personal_info`);
  await recordDecision(
    applicationId,
    application,
    {
      ...application,
      status: 'declined',
      reviewed_at: new Date().toISOString(),
      reviewed_by: adminUserId,
      review_notes: reason || '',
    },
    existingProfile && {
      ...existingProfile,
      accountStatus: 'declined',
      applicationStatus: 'declined',
    },
  );
  log.info('Application declined', { applicationId, userId });

  await updateUserMetadataSafely(supabase, userId, buildDeclineMetadata(appData));

  let clientEmailed = false;
  if (user.email) {
    const deliverTo = resolveContactEmail(user.email, existingProfile) || user.email;
    clientEmailed = await sendEmailSafely(
      () =>
        sendClientDeclineEmail(
          extractDeclineEmailData(
            deliverTo,
            appData,
            reason || '',
            application.application_number || applicationId,
          ),
        ),
      'client decline',
    );
  }
  return { clientEmailed };
}

/**
 * Update application data (admin amendment)
 */
export async function updateApplicationData(
  applicationId: string,
  updatedData: Record<string, unknown>,
  adminUserId: string,
  amendmentNotes?: string,
): Promise<{ amendments_count: number }> {
  const application = await kv.get(`application:${applicationId}`);

  if (!application) {
    throw new Error(ERROR_MESSAGES.APPLICATION.NOT_FOUND);
  }

  const existingData = application.application_data || {};
  const address = existingData.emailAddress;
  if (address && (updatedData.emailAddress ?? address) !== address) {
    throw new Error(ERROR_MESSAGES.APPLICATION.ADDRESS_FIXED);
  }

  // Track which fields changed
  const amendments: string[] = [];
  for (const [key, value] of Object.entries(updatedData)) {
    const oldVal = JSON.stringify(existingData[key] ?? '');
    const newVal = JSON.stringify(value ?? '');
    if (oldVal !== newVal) {
      amendments.push(key);
    }
  }

  const mergedData = { ...existingData, ...updatedData };

  const amendmentRecord: AmendmentRecord = {
    amended_by: adminUserId,
    amended_at: new Date().toISOString(),
    fields_changed: amendments,
    notes: amendmentNotes || '',
  };

  const existingAmendments = application.amendments || [];

  const updatedApplication = {
    ...application,
    application_data: mergedData,
    updated_at: new Date().toISOString(),
    amendments: [...existingAmendments, amendmentRecord],
    last_amended_at: new Date().toISOString(),
    last_amended_by: adminUserId,
  };

  const key = `application:${applicationId}`;
  if (!(await kv.setIfFieldEquals(key, updatedApplication, 'status', String(application.status)))) {
    throw new Error(ERROR_MESSAGES.APPLICATION.INVALID_STATUS);
  }

  // ── Phase 2: Application → Profile sync ────────────────────────────
  // Push changed fields into the client profile so both records stay
  // consistent while the application is in a pre-approval status. Awaited, so
  // it cannot land on top of an approval that follows; it handles its own errors.
  await syncApplicationToProfile(applicationId, mergedData, existingData);

  return { amendments_count: amendments.length };
}
