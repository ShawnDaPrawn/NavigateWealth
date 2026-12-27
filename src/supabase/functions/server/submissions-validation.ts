/**
 * Submissions Validation Schemas
 *
 * Zod schemas for the Submissions Manager endpoints (§4.2 — validation
 * files live alongside their domain routes and services).
 *
 * The public POST /submissions endpoint is unauthenticated — validation
 * is the primary defence layer, matching the pattern used by contact-form
 * and quote-request routes.
 */

import { z } from 'npm:zod@4.6.7';
import { UUID_REGEX } from './shared-validation-utils.ts';

// ── Valid enum values (mirrors submissions-service.ts types) ────────────────

const SUBMISSION_TYPES = [
  'quote',
  'will_draft',
  'tax_planning',
  'consultation',
  'contact',
  'client_signup',
  'change_request',
  'calculator',
] as const;
const SUBMISSION_STATUSES = ['new', 'pending', 'completed', 'archived'] as const;
/**
 * What the public form may say. `ask_vasco` is left out on purpose: a client ID
 * on that channel means the client was signed in (`signedInClientId`).
 */
const SOURCE_CHANNELS = ['website_form', 'admin', 'client_portal'] as const;

// ── Public: Create Submission ───────────────────────────────────────────────

export const CreateSubmissionSchema = z.object({
  type: z.enum(SUBMISSION_TYPES, {
    message: `Invalid submission type. Must be one of: ${SUBMISSION_TYPES.join(', ')}`,
  }),
  sourceChannel: z.enum(SOURCE_CHANNELS, {
    message: `Invalid source channel. Must be one of: ${SOURCE_CHANNELS.join(', ')}`,
  }),
  payload: z
    .record(z.string(), z.unknown())
    .refine((val) => val !== null && typeof val === 'object', 'Payload must be a non-null object'),
  submitterName: z
    .string()
    .max(200)
    .optional()
    .transform((v) => v?.trim()),
  submitterEmail: z
    .string()
    .email('Invalid submitter email format')
    .optional()
    .transform((v) => v?.trim().toLowerCase()),
  // Honeypot field — should be empty. Checked in the route handler (silent reject).
  website: z.string().max(500).optional().default(''),
});

// ── Client portal: ask for a change to a policy ─────────────────────────────

/**
 * What a signed-in client sends from the portal to ask for a change to one of
 * their policies (`POST /client-portal/change-requests`). The client and their
 * email come from the session, never from this body.
 */
const shortText = (max: number) => z.string().trim().max(max);

export const ClientChangeRequestSchema = z.object({
  /** Left out when the request names no policy, such as a claim. */
  holdingId: z.string().trim().min(1).max(120).optional(),
  /** The name the portal shows for the client. Display only: the client is the session. */
  clientName: shortText(200).optional().default(''),
  service: shortText(80).min(1),
  serviceLabel: shortText(120).min(1),
  provider: shortText(160).optional().default(''),
  productName: shortText(200).optional().default(''),
  policyNumber: shortText(120).optional().default(''),
  currentStatus: shortText(60).optional().default(''),
  changeType: shortText(80).min(1),
  changeTypeLabel: shortText(120).min(1),
  changeSummary: shortText(400).optional().default(''),
  additionalNotes: shortText(2000).optional().default(''),
});

export type ClientChangeRequestInput = z.infer<typeof ClientChangeRequestSchema>;

/**
 * Submission types and channels that only a signed-in client may create.
 * The public POST /submissions refuses them, so nobody can file a change
 * request against a client without being that client.
 */
export const SIGNED_IN_ONLY_TYPES: readonly string[] = ['change_request'];
export const SIGNED_IN_ONLY_CHANNELS: readonly string[] = ['client_portal'];

// ── Admin: Update Submission ────────────────────────────────────────────────

export const UpdateSubmissionSchema = z.object({
  status: z
    .enum(SUBMISSION_STATUSES, {
      message: `Invalid status. Must be one of: ${SUBMISSION_STATUSES.join(', ')}`,
    })
    .optional(),
  notes: z.string().max(5000).optional(),
  assignedTo: z.string().max(200).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  updatedBy: z.string().max(200).optional(),
});

/** Which client it is from; null for nobody on the client list. */
export const SubmissionClientSchema = z.object({
  clientId: z.string().regex(UUID_REGEX).toLowerCase().nullable(),
});

// ── Admin: Invite Email ─────────────────────────────────────────────────────

export const InviteEmailSchema = z.object({
  recipientEmail: z
    .string()
    .email('Recipient email is required and must be valid')
    .transform((v) => v.trim().toLowerCase()),
  recipientName: z
    .string()
    .max(200)
    .optional()
    .transform((v) => v?.trim()),
  inviteTypeId: z.string().max(100).optional(),
  formUrl: z.string().url('Form URL is required and must be a valid URL'),
  emailSubject: z.string().max(200).optional(),
  emailBody: z.string().max(10000).optional(),
  emailButtonLabel: z.string().max(100).optional(),
  personalMessage: z.string().max(5000).optional(),
});

// ── Query Filters ───────────────────────────────────────────────────────────

export const SubmissionListQuerySchema = z.object({
  type: z.enum(SUBMISSION_TYPES).optional(),
  status: z.enum(SUBMISSION_STATUSES).optional(),
});
