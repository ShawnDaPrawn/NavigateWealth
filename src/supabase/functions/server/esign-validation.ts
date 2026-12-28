/**
 * E-Signature Module Validation Schemas
 *
 * P1 — Zod validation for esign-routes.ts
 * Compliance-critical: e-sign operations require strict input validation.
 */

import { z } from 'npm:zod@4.6.7';

// --- Signers ---

export const SignerSchema = z
  .object({
    name: z.string().min(1, 'Signer name is required').max(200),
    email: z.string().email('Valid signer email is required'),
    // P5.1 — phone is optional; server normalises to E.164 at send-time.
    phone: z.string().max(32).optional(),
    // A free-text DISPLAY label ("Client", "First Life Assured", "Signer") —
    // printed on the certificate as-is. It was an enum of lowercase kinds,
    // which rejected every save the wizard made (it sends display labels), so
    // draft recipients were never stored. What a recipient DOES is `kind`.
    role: z.string().trim().max(100).optional().default('Signer'),
    kind: z.enum(['signer', 'witness', 'cc']).optional(),
    order: z.number().int().nonnegative().optional(),
    signerType: z.enum(['client', 'adviser', 'witness', 'external']).optional(),
    // P5.1 — per-signer SMS channel opt-in. Never inferred; always
    // explicit, per POPIA s69 direct-marketing consent.
    smsOptIn: z.boolean().optional(),
  })
  .passthrough();

/**
 * A draft may be unfinished: nobody on it yet, a template's places still
 * empty, an address half typed. `recipientsToFinish` checks it when it is sent.
 */
export const DraftSignersSchema = z.object({
  signers: z.array(SignerSchema.extend({ name: z.string().max(200), email: z.string().max(320) })),
});

// --- Fields ---

export const EsignFieldSchema = z
  .object({
    type: z.enum([
      'signature',
      'initials',
      'date',
      'text',
      'checkbox',
      'radio',
      'dropdown',
      // Previously creatable in the studio but rejected here on save —
      // the enum now matches the canonical EsignField union.
      'attachment',
      'auto_date',
      'note',
    ]),
    label: z.string().max(200).optional(),
    required: z.boolean().optional().default(true),
    page: z.number().int().nonnegative(),
    x: z.number().nonnegative(),
    y: z.number().nonnegative(),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    signerId: z.string().optional(),
    // The route stores an unfilled field as `value: null` and returns it that
    // way, and the studio sends back what it was given. `.optional()` alone
    // rejects JSON null, so the second save of any session answered 400
    // "Validation failed" (seen 2026-11-14 and 2026-11-23).
    value: z.string().nullish(),
    options: z.array(z.string()).optional(),
  })
  .passthrough();

// PUT replaces every field, and the studio autosaves after each change, so
// deleting the last field arrives here as an empty list. That used to be
// refused ("At least one field is required") and the deleted field came back
// on reload. Sending an envelope has its own check that fields exist.
export const UpdateFieldsSchema = z.object({
  fields: z.array(EsignFieldSchema),
});

// --- OTP / Verification ---

export const OtpVerifySchema = z.object({
  otp: z.string().min(4).max(10),
});

// --- Signer Portal ---

export const SignerValidateSchema = z.object({
  token: z.string().min(1, 'Signer token is required'),
});

// ============================================================================
// SIGNER PORTAL — snake_case wire format (Stage B / B2)
// ============================================================================
//
// READ THIS BEFORE ADDING A SCHEMA HERE.
//
// There are TWO e-sign APIs with different wire formats, and confusing them is
// not hypothetical — it already happened in this file:
//
//   * SENDER-facing (`esign-sender-*-routes.ts`) — camelCase. The schemas
//     above belong to these and are correctly wired. (The sender-side
//     sign/reject schemas went with the unauthenticated routes that used them;
//     see esign-sender-envelope-routes.ts.)
//   * SIGNER-facing (`esign-signer-*-routes.ts`) — snake_case. Consumed by
//     `src/components/esign-signer/services/esignSignerService.ts`, which posts
//     `access_token` / `signature_data` / `field_values`. These are PUBLIC
//     routes: the caller is an unauthenticated third party holding a link.
//
// This file used to carry a `SignerSubmitSchema` written for the signer routes
// but in the SENDER format (`token`, `signatureData`, `fieldValues` — the last
// as a record, where the handler actually iterates an ARRAY of
// `{ field_id, value }`). It was wired to nothing, and attaching it to
// `/signer/submit` would have rejected every real signature submission in
// production. It has been DELETED (A19), along with four other schemas that
// were likewise unreferenced: EnvelopeContextSchema, InviteSignersSchema,
// UpdateFieldValueSchema and OtpSendSchema.
//
// The reasoning is worth keeping even though the code is gone: a hand-written
// schema that no handler validates against is not neutral. It reads as
// coverage, it drifts silently because nothing exercises it, and it invites the
// "this looks ready, just wire it up" change that takes production down. If a
// schema here has no import, delete it rather than leaving it for someone to
// trust.
//
// The schemas below were derived by reading each handler's own destructuring
// and its own `if (!x) return 400` guards, so they reject exactly what the
// handler already rejects and nothing more. `.passthrough()` throughout: these
// are a GATE against missing/malformed required input, not a closed contract,
// and an unknown extra field must never be the reason a signature fails.

/**
 * One entry of the signer client's `signature_data` array — see
 * `esignSignerService.submitSignature`, which sends one entry per filled field.
 */
const SignatureDataEntrySchema = z
  .object({
    field_id: z.string().optional(),
    type: z.string().optional(),
    value: z.unknown().optional(),
  })
  .passthrough();

/** POST /signer/submit — handler requires access_token AND signature_data. */
export const SignerSubmitBodySchema = z
  .object({
    access_token: z.string().min(1, 'access_token required'),
    // The signer client sends an ARRAY of `{ field_id, type, value }` — one per
    // filled field. This was briefly `z.string()` (#421), which rejected every
    // real submission with a 400: exactly the failure the A19 note above warns
    // about. A bare string (a signature image data URL) is still accepted for
    // older callers. `primarySignatureImage` turns either shape into the one
    // image the certificate needs.
    signature_data: z.union([
      z.string().min(1, 'signature_data required'),
      z.array(SignatureDataEntrySchema),
    ]),
    // Iterated as an array of { field_id, value }; entries missing either are
    // skipped by the handler, so they are tolerated rather than rejected here.
    field_values: z
      .array(
        z.object({ field_id: z.string().optional(), value: z.unknown().optional() }).passthrough(),
      )
      .optional(),
    consent_version: z.string().optional(),
    consent_accepted_at: z.string().optional(),
    signing_reason: z.string().optional(),
    signature_telemetry: z.unknown().optional(),
  })
  .passthrough();

/** POST /signer/reject — handler requires access_token only; reason is free-form. */
export const SignerRejectBodySchema = z
  .object({
    access_token: z.string().min(1, 'access_token required'),
    reason: z.string().max(2000).optional(),
  })
  .passthrough();

/**
 * POST /signer/resend-otp and POST /signer/verify-otp.
 *
 * `otp` is deliberately NOT required here. The handler only demands it when
 * `signer.requires_otp` is true, which is known solely after the token lookup —
 * so requiring it in middleware would reject valid no-OTP envelopes. That check
 * stays in the handler.
 */
export const SignerOtpBodySchema = z
  .object({
    access_token: z.string().min(1, 'access_token required'),
    otp: z.string().optional(),
    access_code: z.string().optional(),
  })
  .passthrough();

/** POST /envelopes/:envelopeId/remind: without a `signerId`, whoever can sign now is reminded. */
export const RemindSignersSchema = z.object({ signerId: z.string().min(1).optional() });

// ============================================================================
// API keys and webhooks (B2 burn-down, 2026-08-22)
// ============================================================================
//
// Derived from each handler's own destructuring, per A19 — the six schemas
// higher in this file were written against an imagined API shape and would have
// rejected live traffic, so nothing here is guessed.
//
// The CREATE routes use `validateBody`: they do a bare `await c.req.json()`
// today via `.catch(() => ({}))` and then reject an empty body themselves, so
// a 400 is already the outcome. The PATCH routes use `validateOptionalBody`:
// they treat an absent body as "change nothing" and return 200, and turning
// that into a 400 would be a behaviour change on a live route.

/** POST /api-keys — `name` is the only field the handler requires. */
export const CreateApiKeySchema = z
  .object({
    name: z.string().min(1, 'A name is required').max(200),
    scopes: z.array(z.string()).optional(),
    expiresAt: z.string().optional(),
  })
  .passthrough();

/** PATCH /api-keys/:id — every field optional; an empty patch is a valid no-op.
 *  `expiresAt` accepts null explicitly, which the handler reads as "clear it". */
export const UpdateApiKeySchema = z
  .object({
    name: z.string().max(200).optional(),
    active: z.boolean().optional(),
    scopes: z.array(z.string()).optional(),
    expiresAt: z.string().nullable().optional(),
  })
  .passthrough();

/** POST /webhooks — the handler additionally runs `assertPublicHttpsUrl` on the
 *  URL and filters `events` against KNOWN_WEBHOOK_EVENTS. Both stay in the
 *  handler: the SSRF check is a network-policy decision, not a shape one, and
 *  the event filter drops unknown values rather than rejecting the request. */
export const CreateWebhookSchema = z
  .object({
    url: z.string().min(1, 'A valid https URL is required'),
    events: z.array(z.string()).min(1, 'At least one event subscription is required'),
    description: z.string().optional(),
  })
  .passthrough();

/** PATCH /webhooks/:id — every field optional; an empty patch is a valid no-op. */
export const UpdateWebhookSchema = z
  .object({
    url: z.string().optional(),
    events: z.array(z.string()).optional(),
    active: z.boolean().optional(),
    description: z.string().optional(),
  })
  .passthrough();

/**
 * The signer's adopted signature image, from either `signature_data` shape the
 * submit route accepts. Prefers a `signature` entry, then `initials`, and only
 * returns an image data URL — the certificate embeds it as a picture, so a
 * typed value or an array would break that render (`esign-certificate-pdf.ts`).
 */
export function primarySignatureImage(signatureData: unknown): string | undefined {
  const isImage = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:image/');
  if (isImage(signatureData)) return signatureData;
  if (!Array.isArray(signatureData)) return undefined;
  for (const kind of ['signature', 'initials']) {
    const hit = signatureData.find(
      (e) =>
        e &&
        typeof e === 'object' &&
        (e as { type?: unknown }).type === kind &&
        isImage((e as { value?: unknown }).value),
    ) as { value: string } | undefined;
    if (hit) return hit.value;
  }
  return undefined;
}
