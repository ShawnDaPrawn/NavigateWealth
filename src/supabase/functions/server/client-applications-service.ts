/**
 * Client Application Lifecycle Service
 * Navigate Wealth Admin Server
 *
 * Business logic for the client-facing application flow and the admin
 * "complete on behalf of client" flow. Both paths write to the same
 * KV structure so resume and dual-path completion work identically.
 *
 * KV Key Convention (SS5.4):
 *   application:{applicationId}             -> Application metadata (status, timestamps, audit)
 *   application:{applicationId}:step_{n}    -> Per-step form data (1-5)
 *
 * Application State Machine:
 *   draft -> in_progress -> submitted -> under_review -> approved | declined
 *
 * The `completedBy` field on each step records who saved the data:
 *   - { type: 'client', userId }   for self-service
 *   - { type: 'admin', userId }    for admin on-behalf-of
 *
 * Saves in the same draft status are last-write-wins. A status change
 * invalidates any pending save or submission based on the previous status.
 *
 * SS4.2: Services own business logic, KV access patterns, and cross-entity consistency.
 */

import * as kv from './kv_store.tsx';
import { latestClientApplication } from './repositories/client-applications.ts';
import { APIError, ValidationError } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { generateApplicationNumber } from './application-number-utils.ts';
import {
  APPLICATION_STEPS,
  applicationStepErrors,
  firstOpenStep,
} from '../../../shared/client-application/steps.ts';
import {
  sendAdminApplicationNotification,
  sendClientApplicationReceivedEmail,
} from './email-service.ts';

const log = createModuleLogger('client-applications-service');

// ── Types ──────────────────────────────────────────────────────────────────────

export type ApplicationLifecycleStatus =
  'draft' | 'in_progress' | 'submitted' | 'under_review' | 'approved' | 'declined' | 'invited';

export interface CompletedBy {
  type: 'client' | 'admin';
  userId: string;
  timestamp: string;
}

export interface StepData {
  stepNumber: number;
  data: Record<string, unknown>;
  completedBy: CompletedBy;
  savedAt: string;
}

export interface ApplicationMetadata {
  id: string;
  userId: string;
  status: ApplicationLifecycleStatus;
  applicationNumber: string;
  currentStep: number;
  stepsCompleted: number[];
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  submittedBy: CompletedBy | null;
  origin: 'self_service' | 'admin_invite' | 'admin_import';
}

// ── Valid state transitions ────────────────────────────────────────────────────

const _VALID_TRANSITIONS: Record<ApplicationLifecycleStatus, ApplicationLifecycleStatus[]> = {
  draft: ['in_progress'],
  in_progress: ['submitted'],
  submitted: ['under_review'],
  under_review: ['approved', 'declined'],
  approved: [],
  declined: [],
  invited: ['in_progress', 'submitted'],
};

// Autosave can arrive after the final submission. Later amendments must go
// through the review workflow, which preserves an audit trail.
function assertDraftEditable(status: string) {
  if (!['draft', 'invited', 'in_progress'].includes(status)) {
    throw new APIError(
      `Cannot edit an application in '${status}' status.`,
      409,
      'APPLICATION_CLOSED',
    );
  }
}

/**
 * What is stored, with a save laid over it. The address on an application is
 * the one of the account and changes with it: once there, no save replaces it.
 */
function answersWith(stored: Record<string, unknown>, saved: Record<string, unknown>) {
  const { emailAddress } = stored;
  return { ...stored, ...saved, ...(emailAddress ? { emailAddress } : {}) };
}

// ── Key helpers ────────────────────────────────────────────────────────────────

function metadataKey(applicationId: string): string {
  return `application:${applicationId}`;
}

function stepKey(applicationId: string, step: number): string {
  return `application:${applicationId}:step_${step}`;
}

// Check the status in the same statement that replaces the metadata. A lost
// race must stop before any step, profile or notification side effects.
async function saveIfStatusMatches(
  applicationId: string,
  expectedStatus: string,
  updated: Record<string, unknown>,
) {
  if (!(await kv.setIfFieldEquals(metadataKey(applicationId), updated, 'status', expectedStatus))) {
    throw new APIError(
      'Application status changed. Reload before retrying.',
      409,
      'APPLICATION_CHANGED',
    );
  }
}

// ── Service ────────────────────────────────────────────────────────────────────

export const clientApplicationsService = {
  /**
   * Create a new application for a user (self-service).
   * Idempotent: if the user already has a non-deprecated application, returns it.
   */
  async create(
    userId: string,
    origin: 'self_service' | 'admin_invite' | 'admin_import' = 'self_service',
  ): Promise<Record<string, unknown>> {
    // Idempotent: check if an application already exists
    const existing = await this.getByUserId(userId);
    if (existing) {
      log.info('Application already exists for user, returning existing', {
        userId,
        id: existing.id,
      });
      return existing;
    }

    const now = new Date().toISOString();
    const applicationId = crypto.randomUUID();

    const application: Record<string, unknown> = {
      id: applicationId,
      user_id: userId,
      status: 'draft',
      application_number: await generateApplicationNumber(),
      currentStep: 1,
      stepsCompleted: [],
      createdAt: now,
      created_at: now,
      updatedAt: now,
      updated_at: now,
      submittedAt: null,
      submitted_at: null,
      submittedBy: null,
      origin,
      application_data: {},
    };

    await kv.set(metadataKey(applicationId), application);
    log.info('Application created', { applicationId, userId, origin });

    return application;
  },

  /**
   * Get or create an application for a user (upsert pattern).
   * Used by save-progress to ensure the application exists before saving.
   */
  async getOrCreate(userId: string): Promise<Record<string, unknown>> {
    const existing = await this.getByUserId(userId);
    if (existing) return existing;
    return this.create(userId, 'self_service');
  },

  getByUserId: latestClientApplication,

  /**
   * Get application metadata by application ID.
   */
  async getById(applicationId: string): Promise<Record<string, unknown> | null> {
    return (await kv.get(metadataKey(applicationId))) as Record<string, unknown> | null;
  },

  /**
   * Save a single step's form data.
   * Also updates the application metadata (currentStep, stepsCompleted, status).
   *
   * Pre-population: if step 1 and no data exists, the caller should
   * pass user_metadata fields in the data payload.
   */
  async saveStep(
    applicationId: string,
    step: number,
    data: Record<string, unknown>,
    completedBy: CompletedBy,
  ): Promise<{ success: boolean; application: Record<string, unknown> }> {
    // Validate step range
    if (step < 1 || step > 5) {
      throw new Error(`Invalid step number: ${step}. Must be 1-5.`);
    }

    const application = (await kv.get(metadataKey(applicationId))) as Record<
      string,
      unknown
    > | null;
    if (!application) {
      throw new Error(`Application not found: ${applicationId}`);
    }

    const previousStatus = application.status as string;
    assertDraftEditable(previousStatus);

    // Build step entry
    const stepData: StepData = {
      stepNumber: step,
      data,
      completedBy,
      savedAt: new Date().toISOString(),
    };

    // Update stepsCompleted array
    const stepsCompleted = (application.stepsCompleted as number[]) || [];
    if (!stepsCompleted.includes(step)) {
      stepsCompleted.push(step);
      stepsCompleted.sort();
    }

    // Also merge step data into application_data for backward compatibility
    // with the existing admin Applications module that reads application_data
    const existingAppData = (application.application_data || {}) as Record<string, unknown>;
    const mergedAppData = { ...answersWith(existingAppData, data), currentStep: step };

    const now = new Date().toISOString();

    const updatedApplication = {
      ...application,
      status: 'in_progress',
      currentStep: step,
      stepsCompleted,
      updatedAt: now,
      application_data: mergedAppData,
      updated_at: now,
    };
    await saveIfStatusMatches(applicationId, previousStatus, updatedApplication);
    await kv.set(stepKey(applicationId, step), stepData);

    log.info('Step saved', { applicationId, step, completedByType: completedBy.type });

    return { success: true, application: updatedApplication };
  },

  /**
   * Load a single step's form data.
   */
  async getStep(applicationId: string, step: number): Promise<StepData | null> {
    return (await kv.get(stepKey(applicationId, step))) as StepData | null;
  },

  /**
   * Load all steps for an application (for resume or admin review).
   */
  async getAllSteps(applicationId: string): Promise<Record<number, StepData>> {
    const keys = [1, 2, 3, 4, 5].map((s) => stepKey(applicationId, s));
    const values = await kv.mget(keys);

    const result: Record<number, StepData> = {};
    values.forEach((val, idx) => {
      if (val) {
        result[idx + 1] = val as StepData;
      }
    });

    return result;
  },

  /**
   * Submit a completed application for review.
   * Supports two save paths:
   *   1. Per-step entries (admin flow via saveStep) — checks step KV entries
   *   2. Bulk save (client flow via saveProgress) — checks application_data blob
   * If any step is missing, falls back to validating application_data.
   */
  async submit(
    applicationId: string,
    submittedBy: CompletedBy,
  ): Promise<{ success: boolean; application: Record<string, unknown> }> {
    const application = (await kv.get(metadataKey(applicationId))) as Record<
      string,
      unknown
    > | null;
    if (!application) {
      throw new Error(`Application not found: ${applicationId}`);
    }

    const status = application.status as string;
    if (status !== 'in_progress' && status !== 'draft' && status !== 'invited') {
      throw new APIError(
        `Cannot submit application in '${status}' status. Must be in_progress.`,
        409,
        'APPLICATION_CLOSED',
      );
    }

    // Try per-step entries first (admin per-step flow)
    const steps = await this.getAllSteps(applicationId);
    const hasAllSteps = [1, 2, 3, 4, 5].every((step) => steps[step]);

    // Both save paths update application_data. Use step history only to
    // fill gaps on older records, never to undo a later edit or withdrawal.
    const finalAppData: Record<string, unknown> = {};
    if (hasAllSteps) {
      for (const step of Object.values(steps)) Object.assign(finalAppData, step.data);
    }
    Object.assign(finalAppData, application.application_data);

    // The merged form needs what every page of it asks for. Five saved rows
    // alone prove neither an identity number nor consent.
    const step = firstOpenStep(finalAppData);
    const missing = applicationStepErrors(step, finalAppData);
    if (missing.length > 0) {
      throw new ValidationError(
        `Cannot submit yet. Step ${step} of ${APPLICATION_STEPS}: ${missing.join('. ')}.`,
      );
    }

    const now = new Date().toISOString();
    const updatedApplication = {
      ...application,
      status: 'submitted',
      submittedAt: now,
      submitted_at: now,
      updatedAt: now,
      updated_at: now,
      submittedBy,
      application_data: {
        ...finalAppData,
        currentStep: 5,
      },
    };

    await saveIfStatusMatches(applicationId, status, updatedApplication);

    // Also update the user profile's applicationStatus
    const userId = application.user_id as string;
    if (userId) {
      try {
        const profileKey = `user_profile:${userId}:personal_info`;
        const profile = (await kv.get(profileKey)) as Record<string, unknown> | null;
        if (profile) {
          await kv.set(profileKey, {
            ...profile,
            accountStatus: 'submitted_for_review',
            applicationStatus: 'submitted',
            metadata: {
              ...((profile.metadata as Record<string, unknown>) || {}),
              updatedAt: now,
            },
          });
        }
      } catch (profileErr) {
        log.error('Failed to update profile status on submit (non-blocking)', profileErr);
      }
    }

    // Send email notifications (non-blocking — submission should not fail if emails fail)
    // Applications made by this service had it as `applicationNumber` at first.
    const applicationNumber = String(
      application.application_number || application.applicationNumber || '',
    );
    const clientName =
      [finalAppData.firstName, finalAppData.lastName].filter(Boolean).join(' ') || 'Client';
    const clientEmail = (finalAppData.emailAddress || '') as string;

    try {
      await Promise.all([
        sendAdminApplicationNotification({
          applicationNumber,
          clientName,
          clientEmail,
          applicationType: 'Personal Client',
        }),
        clientEmail
          ? sendClientApplicationReceivedEmail({
              to: clientEmail,
              clientName,
              applicationNumber,
            })
          : Promise.resolve(),
      ]);
      log.info('Submission notification emails sent', { applicationId, applicationNumber });
    } catch (emailErr) {
      log.error('Failed to send submission notification emails (non-blocking)', emailErr);
    }

    log.info('Application submitted', { applicationId, submittedByType: submittedBy.type });

    return { success: true, application: updatedApplication };
  },

  /**
   * Save all form data at once (backward-compatible with existing save-progress).
   * This wraps the per-step logic for compatibility with the current
   * useOnboarding hook which saves all data as one blob.
   */
  async saveProgress(
    applicationId: string,
    applicationData: Record<string, unknown>,
    userId: string,
  ): Promise<{ success: boolean }> {
    const now = new Date().toISOString();
    const application = (await kv.get(metadataKey(applicationId))) as Record<
      string,
      unknown
    > | null;

    if (!application) {
      throw new Error(`Application not found: ${applicationId}`);
    }

    const previousStatus = application.status as string;
    assertDraftEditable(previousStatus);

    const existingAppData = (application.application_data || {}) as Record<string, unknown>;
    await saveIfStatusMatches(applicationId, previousStatus, {
      ...application,
      status: 'in_progress',
      application_data: answersWith(existingAppData, applicationData),
      updated_at: now,
      updatedAt: now,
    });

    // Multi-entry consistency (SS5.4, SS12.3):
    // Update both the application record AND the user profile's accountStatus
    // to ensure route guards on the frontend work after page refresh.
    const profileKey = `user_profile:${userId}:personal_info`;
    try {
      const profile = (await kv.get(profileKey)) as Record<string, unknown> | null;
      const current = profile?.accountStatus;
      if (profile && (!current || current === 'no_application' || current === 'draft')) {
        const updatedProfile = {
          ...profile,
          accountStatus: 'application_in_progress',
          metadata: {
            ...((profile.metadata as Record<string, unknown>) || {}),
            updatedAt: now,
          },
        };
        if (typeof current === 'string') {
          await kv.setIfFieldEquals(profileKey, updatedProfile, 'accountStatus', current);
        } else {
          // Legacy profiles have no accountStatus to compare.
          await kv.set(profileKey, updatedProfile);
        }
      }
    } catch (profileErr) {
      log.error(
        'Failed to sync profile accountStatus during save-progress (non-blocking)',
        profileErr,
      );
    }

    return { success: true };
  },
};
