/**
 * esign envelope CRUD + draft routes (Phase 5 decomposition).
 * ===========================================================
 *
 * Extracted verbatim from esign-routes.ts: the envelope lifecycle surface —
 * the public /verify-hash document-hash check, list / wipe-all envelopes,
 * envelope upload (create from PDF), single-envelope fetch, and the draft
 * editing routes (draft-signers, draft-settings). Mounted via
 * `esignRoutes.route('/', envelopesRoutes)`. Depends on shared esign services
 * + esign-route-helpers; behaviour-preserving, guarded by the envelope CRUD +
 * draft contract group landed ahead of this cut.
 */
import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { EsignKeys } from './esign-keys.ts';
import { getAuthContext, requireAdmin, requireSuperAdmin } from './auth-mw.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { rateLimit } from './esign-rate-limit.ts';
import { requireIdempotency } from './idempotency.ts';
import { formatZodError } from './shared-validation-utils.ts';
import { DraftSignersSchema } from './esign-validation.ts';
import { getRequestMetadata, resolveFirmId, ensureStorageBuckets } from './esign-route-helpers.ts';
import { belongsToFirm } from './esign-firm-scope.ts';
import {
  createEnvelope,
  createDocument,
  getEnvelopeDetails,
  getAllEnvelopes,
  clearAllEsignData,
  logAuditEvent,
} from './esign-services.ts';
import {
  uploadDocument,
  validateDocument,
  calculateHash,
  extractPageCount,
  getDocumentUrl,
} from './esign-storage.ts';
import { analyzeUploadedPdf } from './esign-pdf-analysis.ts';
import { PDFService } from './esign-pdf.service.ts';
import { AdminAuditService } from './admin-audit-service.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { authErrorResponse } from './esign-auth-error-response.ts';

const log = createModuleLogger('esign-envelopes-routes');

const envelopesRoutes = new Hono();

type VerifyMatch = 'original' | 'signed';
interface VerifyIndexEntry {
  envelope_id: string;
  match_type: VerifyMatch;
}

const isLiveEnvelope = (item: unknown): item is Record<string, unknown> =>
  !!item &&
  typeof item === 'object' &&
  !Array.isArray(item) &&
  !!(item as Record<string, unknown>).id &&
  !!(item as Record<string, unknown>).status &&
  // P6.8 — soft-deleted envelopes don't take part in verify-hash lookups.
  // The document still exists in storage but is logically gone.
  !(item as Record<string, unknown>).deleted_at;

/**
 * Find the envelope a document hash belongs to.
 *
 * Fast path: the hash index written when an envelope completes (one read).
 * Slow path, for envelopes completed before the index existed: scan the
 * envelopes — sealed hashes first, then the original uploads with ONE batched
 * read rather than one sequential read per envelope — and backfill the index
 * so the next check of the same file is a single read.
 */
async function findEnvelopeByHash(
  hash: string,
): Promise<{ envelope: Record<string, unknown>; matchType: VerifyMatch } | null> {
  const indexed = (await kv.get(EsignKeys.verifyHashIndex(hash))) as VerifyIndexEntry | null;
  if (indexed?.envelope_id) {
    const envelope = await kv.get(EsignKeys.envelope(indexed.envelope_id));
    // Re-check against the record: a soft delete, or a re-seal that replaced
    // the signed copy, must not keep verifying through a stale index row.
    if (
      isLiveEnvelope(envelope) &&
      (indexed.match_type === 'original' || envelope.signed_document_hash === hash)
    ) {
      return { envelope, matchType: indexed.match_type };
    }
  }

  const allValues = await kv.getByPrefix(EsignKeys.PREFIX_ENVELOPE);
  const envelopes = allValues.filter(isLiveEnvelope);

  let found: { envelope: Record<string, unknown>; matchType: VerifyMatch } | null = null;
  const sealed = envelopes.find((env) => env.signed_document_hash === hash);
  if (sealed) {
    found = { envelope: sealed, matchType: 'signed' };
  } else {
    const withDocs = envelopes.filter((env) => typeof env.document_id === 'string');
    const docs = withDocs.length
      ? await kv.mget(withDocs.map((env) => EsignKeys.PREFIX_DOCUMENT + env.document_id))
      : [];
    const i = docs.findIndex((doc: { hash?: unknown } | null) => doc?.hash === hash);
    if (i >= 0) found = { envelope: withDocs[i], matchType: 'original' };
  }

  if (found) {
    const entry: VerifyIndexEntry = {
      envelope_id: found.envelope.id as string,
      match_type: found.matchType,
    };
    try {
      await kv.set(EsignKeys.verifyHashIndex(hash), entry);
    } catch (err) {
      log.warn('Verify index backfill failed (non-fatal)', { error: getErrMsg(err) });
    }
  }
  return found;
}

/**
 * POST /verify-hash — the public authenticity check behind /verify.
 *
 * The browser hashes the PDF locally and sends only the SHA-256; the file
 * never leaves the person's device. Public by design, so it is rate limited.
 */
envelopesRoutes.post('/verify-hash', rateLimit('VERIFY_DOCUMENT'), async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as { hash?: unknown };
    const hash = typeof body.hash === 'string' ? body.hash.trim().toLowerCase() : '';
    if (!hash || hash.length > 128) {
      return c.json({ error: 'hash is required' }, 400);
    }

    const match = await findEnvelopeByHash(hash);
    if (!match) {
      return c.json({
        verified: false,
        message:
          'No matching document found. The file may have been modified after signing, or it was not signed through this platform.',
      });
    }
    const { envelope: matchedEnvelope, matchType } = match;

    // Only the sealed copy belongs to one envelope. An original can be a blank
    // form that went to many people, and the envelope found first may be a
    // stranger's. Naming it told anyone who holds the form who had signed it.
    if (matchType === 'original') {
      return c.json({
        verified: true,
        matchType,
        sealed: false,
        message:
          'Document verified. This matches the original uploaded document. The signed copy may have additional content (signatures, certificate). Check the signed copy to see who signed it and when.',
      });
    }

    // Fetch signers
    const rawSIds = await kv.get(EsignKeys.envelopeSigners(matchedEnvelope.id as string));
    const signerIds = Array.isArray(rawSIds) ? rawSIds : [];
    const signers = signerIds.length
      ? await kv.mget(signerIds.map((id: string) => EsignKeys.PREFIX_SIGNER + id))
      : [];
    const validSigners = signers.filter(
      // A copy-only recipient never signed anything; listing them as a
      // signatory of the document would be wrong.
      (s: Record<string, unknown> | null) => !!s && s.kind !== 'cc',
    );

    return c.json({
      verified: true,
      matchType,
      // The sealed copy carries the platform's PKCS#7 signature; the original
      // upload does not.
      sealed: true,
      envelope: {
        id: matchedEnvelope.id,
        title: matchedEnvelope.title,
        status: matchedEnvelope.status,
        completedAt: matchedEnvelope.completed_at || null,
        createdAt: matchedEnvelope.created_at,
      },
      signers: validSigners.map((s: Record<string, unknown>) => ({
        name: s.name,
        role: s.role,
        status: s.status,
        signedAt: s.signed_at || null,
      })),
      message:
        matchedEnvelope.status === 'completed'
          ? 'Document verified. This is an authentic signed and sealed document from Navigate Wealth.'
          : `Document found but envelope status is "${matchedEnvelope.status}". Signing may not be complete.`,
    });
  } catch (error: unknown) {
    log.error('Verify hash error:', error);
    return c.json({ error: 'Verification failed. Please try again.' }, 500);
  }
});

// ==================== ENVELOPE ROUTES ====================

/**
 * GET /envelopes — the aggregate envelope list. ADMIN ONLY, and now enforced.
 *
 * THE HOLE THIS CLOSES
 * --------------------
 * The docstring said "admin only" and nothing checked it. `getAuthContext`
 * authenticates but does not authorise, so ANY authenticated user reached this
 * route — and 188 of the 193 accounts on this deployment are clients.
 *
 * The only reason that was not a live cross-tenant leak is an accident:
 * `belongsToFirm` requires an exact non-empty `firm_id` match, and no user
 * carries `app_metadata.firm_id`, so `resolveFirmId` falls back to the caller's
 * user id and the filter matched almost nothing. A leak held shut by a filter
 * that was too strict to work is not a control — repairing the filter alone
 * would have opened it.
 *
 * `requireAdmin` resolves the role through `resolveTrustedRole`, whose FIRST
 * step is the super-admin email allowlist. That matters here: no account on
 * this deployment has `app_metadata.role`, so a gate keyed on that alone would
 * have locked out every user including the owner.
 *
 * Clients are not left without a path — they read their own envelopes through
 * `GET /clients/:clientId/envelopes`, which checks ownership of the client id.
 */
envelopesRoutes.get('/envelopes', requireAdmin, async (c) => {
  try {
    // Read the user `requireAdmin` already put on the context. (`getAuthContext`
    // would return the same verification — a guard records it and the helper
    // reuses it for the same token — but the context value is the direct read.)
    const user = c.get('user') as { id: string; app_metadata?: Record<string, unknown> };

    // Get query params
    const status = c.req.query('status');

    const envelopes = await getAllEnvelopes(status);

    // P6.9 — firm scope on every read of the aggregate list.
    //
    // `belongsToFirm` denies a record whose `firm_id` is absent, empty, or
    // different from the caller's. It does NOT treat a missing `firm_id` (or
    // the literal 'standalone') as public — the comment that used to sit here
    // claimed it did, which is exactly backwards and would have talked the next
    // reader into loosening a boundary.
    const scoped = (envelopes as Array<Record<string, unknown>>).filter((e) =>
      belongsToFirm(user, { firm_id: (e.firm_id as string | undefined) ?? null }),
    );

    return c.json({ envelopes: scoped });
  } catch (error: unknown) {
    log.error('❌ Get all envelopes error:', error);
    return authErrorResponse(error, 'Failed to fetch envelopes');
  }
});

/**
 * DELETE /envelopes
 * Clear all envelopes and related data (Admin only)
 */
envelopesRoutes.delete('/envelopes', requireSuperAdmin, async (c) => {
  try {
    // `requireSuperAdmin` already resolved and validated this caller; re-reading
    // the context costs nothing where `getAuthContext` would repeat the Supabase
    // Auth round trip and the account-security read.
    const user = c.get('user') as {
      id: string;
      email?: string;
      app_metadata?: Record<string, unknown>;
    };

    // Safety check - require a confirmation query param
    const confirm = c.req.query('confirm');
    if (confirm !== 'true') {
      return c.json({ error: 'Confirmation required. set confirm=true' }, 400);
    }

    await clearAllEsignData();

    // Log audit event for the wipe
    const { ip, userAgent } = getRequestMetadata(c);
    await logAuditEvent({
      envelopeId: 'system',
      actorType: 'sender_user',
      actorId: user.id,
      action: 'system_reset',
      ip,
      userAgent,
      email: user.email,
      metadata: { note: 'Full system wipe initiated' },
    });

    // Admin audit trail (non-blocking — §12.2)
    AdminAuditService.record({
      actorId: user.id,
      actorRole: 'admin',
      category: 'security',
      action: 'esign_system_reset',
      summary: 'All e-signature data cleared (system wipe)',
      severity: 'critical',
      entityType: 'system',
    }).catch(() => {});

    return c.json({ success: true, message: 'All E-Signature data cleared' });
  } catch (error: unknown) {
    log.error('❌ Clear all data error:', error);
    return authErrorResponse(error, 'Failed to clear data');
  }
});

/**
 * POST /envelopes/upload
 * Upload a PDF document and create an envelope
 */
envelopesRoutes.post(
  '/envelopes/upload',
  requireAdmin,
  requireIdempotency(),
  rateLimit('SENDER_MUTATE'),
  async (c) => {
    try {
      // Authenticate
      const ctx = await getAuthContext(c);
      const user = ctx.user;

      // Ensure storage buckets exist (lazy init)
      await ensureStorageBuckets();

      // Parse multipart form data — use { all: true } so duplicate keys
      // (e.g. multiple files under 'files') are returned as arrays.
      // Wrap in try/catch because Hono's parseBody calls formData.forEach()
      // internally, which throws if the body cannot be parsed as FormData
      // (e.g. missing/malformed Content-Type boundary, already-consumed stream).
      let body: Record<string, unknown>;
      try {
        body = await c.req.parseBody({ all: true });
      } catch (parseErr: unknown) {
        log.error('Failed to parse multipart form data:', parseErr);
        return c.json(
          {
            error: 'Invalid form data. Ensure the request uses multipart/form-data encoding.',
            details: getErrMsg(parseErr),
          },
          400,
        );
      }

      // With { all: true }, duplicate keys become arrays.
      // Single values remain as-is, so normalise both cases.
      let files: File[] = [];

      const rawFiles = body['files'] ?? body['file'];
      if (rawFiles) {
        if (Array.isArray(rawFiles)) {
          files = rawFiles.filter((f: unknown): f is File => f instanceof File);
        } else if (rawFiles instanceof File) {
          files = [rawFiles];
        }
      }

      // contextStr may also be wrapped in an array by { all: true }
      const contextStr: string | undefined = Array.isArray(body['context'])
        ? (body['context'][0] as string)
        : (body['context'] as string);

      if (files.length === 0 || !contextStr) {
        return c.json({ error: 'Files and context required' }, 400);
      }

      const context = JSON.parse(contextStr);
      const {
        clientId,
        adviceCaseId,
        requestId,
        productId,
        title,
        message,
        expiryDays,
        // P4.1 / P4.2 — when uploading from the express wizard the
        // template id + version are forwarded so the envelope record
        // pins the exact snapshot it was materialised from.
        templateId,
        templateVersion,
        // P4.7 / P4.8 — bulk-send and packet provenance (ignored when
        // not present; populated by the campaign worker / packet runner).
        campaignId,
        packetRunId,
        packetStepIndex,
      } = context;

      if (!title) {
        return c.json({ error: 'title required in context' }, 400);
      }

      // Use 'standalone' as clientId if not provided (for standalone e-sign module)
      const effectiveClientId = clientId || 'standalone';

      // Process files
      let finalFileBuffer: Uint8Array;
      let finalFileName: string;

      // Checked one by one, before they are combined: afterwards the reason no
      // longer says which file it was.
      const buffers: Uint8Array[] = [];
      for (const file of files) {
        const buffer = new Uint8Array(await file.arrayBuffer());
        const validation = validateDocument(buffer, file.name);
        if (!validation.valid) {
          const which = files.length > 1 ? `${file.name}: ` : '';
          return c.json({ error: which + validation.error }, 400);
        }
        buffers.push(buffer);
      }

      if (files.length === 1) {
        finalFileName = files[0].name;
        finalFileBuffer = buffers[0];
      } else {
        // Merge files, in the order the client sent them
        log.info('Merging files for an envelope', { files: files.length });
        finalFileBuffer = await PDFService.mergeDocuments(buffers);
        // Create a meaningful name for the merged file
        finalFileName = `${title.replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf`;
      }

      // Calculate hash and page count
      const hash = await calculateHash(finalFileBuffer);
      const pageCount = await extractPageCount(finalFileBuffer);

      // Generate IDs. New e-sign records must live in the authenticated
      // sender's firm scope or the dashboard history list will immediately
      // filter them back out as "not mine".
      const documentId = crypto.randomUUID();
      const firmId = resolveFirmId(user);

      // Determine MIME type (Always PDF for merged or single PDF, but if single was docx we might have issues)
      // The current validateDocument allows PDF. If we merged, it's definitely PDF.
      // If it was a single file, it could be DOC/DOCX but validateDocument might catch it if it expects PDF headers?
      // Let's assume input is PDF for now as PDFService expects PDF.
      const mimeType = 'application/pdf';

      // Upload to storage
      const { path, error: uploadError } = await uploadDocument(
        firmId,
        documentId,
        finalFileBuffer,
        finalFileName,
        mimeType,
      );

      if (uploadError || !path) {
        return c.json({ error: uploadError || 'Upload failed' }, 500);
      }

      // Create document record
      await createDocument({
        id: documentId,
        firm_id: firmId,
        storage_path: path,
        original_filename: finalFileName,
        page_count: pageCount,
        hash,
        created_at: new Date().toISOString(),
      });

      // Create envelope
      const { envelopeId, error: envError } = await createEnvelope({
        firmId,
        clientId: effectiveClientId,
        title,
        documentId,
        createdByUserId: user.id,
        adviceCaseId,
        requestId,
        productId,
        signers: [],
        message,
        expiryDays,
        signingMode: context.signingMode || 'sequential',
        templateId,
        templateVersion,
        campaignId,
        packetRunId,
        packetStepIndex,
      });

      if (envError || !envelopeId) {
        return c.json({ error: envError || 'Failed to create envelope' }, 500);
      }

      // Get envelope details
      const envelope = await getEnvelopeDetails(envelopeId);
      const documentUrl = await getDocumentUrl(path);

      // Log audit event
      const { ip, userAgent } = getRequestMetadata(c);
      await logAuditEvent({
        envelopeId,
        actorType: 'sender_user',
        actorId: user.id,
        action: 'document_uploaded',
        ip,
        userAgent,
        email: user.email,
        metadata: { filename: finalFileName, pageCount, hash, fileCount: files.length },
      });

      // Admin audit trail (non-blocking — §12.2)
      AdminAuditService.record({
        actorId: user.id,
        actorRole: 'admin',
        category: 'configuration',
        action: 'esign_envelope_created',
        summary: `E-signature envelope created: ${title || finalFileName}`,
        severity: 'info',
        entityType: 'envelope',
        entityId: envelopeId,
        metadata: { fileName: finalFileName, pageCount },
      }).catch(() => {});

      // ── Phase 3.1 + 3.2 — surface field-placement suggestions ──
      // Best-effort: never block upload on analysis failure. The studio shows
      // these as opt-in suggestions ("From PDF form" / "Smart anchor") that
      // the sender can accept individually or via "Accept all".
      let fieldCandidates: Awaited<ReturnType<typeof analyzeUploadedPdf>>['candidates'] = [];
      try {
        const analysis = await analyzeUploadedPdf(finalFileBuffer);
        fieldCandidates = analysis.candidates;
        log.info(
          `Upload analysis: ${fieldCandidates.length} candidate(s) in ${analysis.durationMs}ms (ok=${analysis.ok})`,
        );
      } catch (analysisErr) {
        log.warn('PDF analysis threw (non-fatal):', { error: String(analysisErr) });
      }

      if (!envelope) {
        return c.json({ error: 'Envelope not found after creation' }, 500);
      }

      return c.json({
        envelope: {
          ...envelope,
          document: {
            ...envelope.document,
            url: documentUrl,
          },
        },
        // Frontend studio reads `field_candidates` and offers "Accept" /
        // "Accept all" / "Dismiss" actions per candidate. Empty list = no
        // suggestions; the studio still works as before.
        field_candidates: fieldCandidates,
      });
    } catch (error: unknown) {
      log.error('❌ Upload error:', error);
      return authErrorResponse(error, 'Upload failed');
    }
  },
);

/**
 * GET /envelopes/:envelopeId
 * Get envelope details with signers, fields, and document URL
 */
envelopesRoutes.get('/envelopes/:envelopeId', requireAdmin, async (c) => {
  try {
    // Authenticate
    const ctx = await getAuthContext(c);
    const envelopeId = c.req.param('envelopeId')!;

    // Get envelope details
    const envelope = await getEnvelopeDetails(envelopeId);

    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }

    // P6.9 — firm scope. Return 404 rather than 403 on mismatch so
    // cross-firm probing can't distinguish "not mine" from "doesn't
    // exist".
    if (!belongsToFirm(ctx.user, { firm_id: (envelope.firm_id as string | undefined) ?? null })) {
      return c.json({ error: 'Envelope not found' }, 404);
    }

    // P6.8 — soft-deleted envelopes are invisible to normal detail
    // reads. Recovery-bin UI uses the dedicated `/recovery-bin` route.
    if ((envelope as { deleted_at?: string }).deleted_at) {
      return c.json({ error: 'Envelope not found' }, 404);
    }

    // Get document URL
    const documentPath = envelope.document?.storage_path;
    const documentUrl = documentPath ? await getDocumentUrl(documentPath) : null;

    return c.json({
      ...envelope,
      document: {
        ...envelope.document,
        url: documentUrl,
      },
    });
  } catch (error: unknown) {
    log.error('❌ Get envelope error:', error);
    return authErrorResponse(error, 'Failed to fetch envelope');
  }
});

/**
 * PUT /envelopes/:envelopeId/draft-signers
 * Persist signer configuration on a draft envelope so it survives page
 * reloads / "Continue Editing" resume flow.  These are NOT the real signer
 * records (those are created at invite-send time); they are the lightweight
 * form data the admin entered during the recipients step.
 */
envelopesRoutes.put('/envelopes/:envelopeId/draft-signers', requireAdmin, async (c) => {
  try {
    // `await getAuthContext(c);` — with the result discarded — is what stood
    // here. That authenticates and then throws the answer away, which is the
    // same shape esign-route-helpers.ts documents for the eight download
    // handlers, except this one WRITES: any authenticated user could replace
    // the signer list on any draft envelope by supplying its id, and 188 of
    // the 193 accounts on this deployment are clients. Ownership is the
    // control here, not authentication.
    const ctx = await getAuthContext(c);
    const envelopeId = c.req.param('envelopeId')!;

    const body = await c.req.json();
    const parsed = DraftSignersSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
    }
    const { signers } = parsed.data;

    // Fetch the envelope
    const envelope = await kv.get(EsignKeys.envelope(envelopeId));
    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }

    // A cross-firm id must be INDISTINGUISHABLE from an unknown one, or this
    // route is an envelope-id oracle: submit a guessed id with a valid body and
    // the status code tells you whether someone else's envelope exists.
    //
    // `firmScopeResponse` maps the scope error to 403, which is exactly that
    // tell — an earlier version of this comment claimed the opposite of what
    // the code did. `GET /envelopes/:envelopeId` above already answers 404 on a
    // firm mismatch for this reason; this matches it.
    if (!belongsToFirm(ctx.user, { firm_id: (envelope.firm_id as string | undefined) ?? null })) {
      log.warn('Draft-signers write denied by firm scope', {
        envelopeId,
        callerFirmId: resolveFirmId(ctx.user),
      });
      return c.json({ error: 'Envelope not found' }, 404);
    }

    // Only allow updates to draft envelopes
    if (envelope.status !== 'draft') {
      return c.json({ error: 'Can only update signers on draft envelopes' }, 400);
    }

    // Persist the draft signer config on the envelope record
    const updated = {
      ...envelope,
      draft_signers: signers,
      updated_at: new Date().toISOString(),
    };

    await kv.set(EsignKeys.envelope(envelopeId), updated);

    log.info(`Saved ${signers.length} draft signer(s) on envelope ${envelopeId}`);

    return c.json({ success: true, count: signers.length });
  } catch (error: unknown) {
    log.error('Save draft signers error:', error);
    return authErrorResponse(error, 'Failed to save draft signers');
  }
});

/**
 * PATCH /envelopes/:envelopeId/draft-settings
 *
 * Allow the sender to edit envelope-level metadata (title, message, expiry,
 * signing mode) on a *draft* envelope from inside the prepare studio. We
 * deliberately do NOT allow editing these fields once the envelope is sent
 * because the audit trail and signer notifications already reference them —
 * mutating after-the-fact would create a confusing trail.
 *
 * All fields are optional in the body; only provided keys are written. This
 * keeps the surface flexible for the studio's settings popover and any
 * future quick-edit UIs.
 */
envelopesRoutes.patch('/envelopes/:envelopeId/draft-settings', requireAdmin, async (c) => {
  try {
    const ctx = await getAuthContext(c);
    const user = ctx.user;
    const envelopeId = c.req.param('envelopeId')!;

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;

    const envelope = await kv.get(EsignKeys.envelope(envelopeId));
    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }
    // Same firm check as draft-signers above, and for the same reason answered
    // as 404: this rewrote the title, message, expiry and settings of ANY
    // draft whose id it was given, and returned the whole envelope.
    if (!belongsToFirm(user, { firm_id: (envelope.firm_id as string | undefined) ?? null })) {
      log.warn('Draft-settings write denied by firm scope', {
        envelopeId,
        callerFirmId: resolveFirmId(user),
      });
      return c.json({ error: 'Envelope not found' }, 404);
    }
    if (envelope.status !== 'draft') {
      return c.json({ error: 'Can only update settings on draft envelopes' }, 400);
    }

    const updates: Record<string, unknown> = {};
    const changed: Record<string, { from: unknown; to: unknown }> = {};

    if (typeof body.title === 'string') {
      const trimmed = body.title.trim();
      if (trimmed.length < 3 || trimmed.length > 200) {
        return c.json({ error: 'Title must be between 3 and 200 characters' }, 400);
      }
      if (trimmed !== envelope.title) {
        changed.title = { from: envelope.title, to: trimmed };
        updates.title = trimmed;
      }
    }

    if (typeof body.message === 'string' || body.message === null) {
      const next = typeof body.message === 'string' ? body.message.trim().slice(0, 1000) : null;
      if (next !== (envelope.message ?? null)) {
        changed.message = { from: envelope.message ?? null, to: next };
        updates.message = next;
      }
    }

    // Accept either an absolute ISO `expires_at` or a relative `expiryDays`
    // (number of days from "now"). The studio uses the relative form.
    let nextExpiresAt: string | null | undefined;
    if (typeof body.expires_at === 'string') {
      const dt = new Date(body.expires_at);
      if (Number.isNaN(dt.getTime())) {
        return c.json({ error: 'Invalid expires_at' }, 400);
      }
      nextExpiresAt = dt.toISOString();
    } else if (body.expires_at === null) {
      nextExpiresAt = null;
    } else if (typeof body.expiryDays === 'number' && Number.isFinite(body.expiryDays)) {
      const days = Math.max(1, Math.min(365, Math.floor(body.expiryDays)));
      nextExpiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    }
    if (nextExpiresAt !== undefined && nextExpiresAt !== (envelope.expires_at ?? null)) {
      changed.expires_at = { from: envelope.expires_at ?? null, to: nextExpiresAt };
      updates.expires_at = nextExpiresAt;
    }

    if (
      typeof body.signing_mode === 'string' &&
      ['sequential', 'parallel'].includes(body.signing_mode)
    ) {
      if (body.signing_mode !== envelope.signing_mode) {
        changed.signing_mode = {
          from: envelope.signing_mode ?? 'sequential',
          to: body.signing_mode,
        };
        updates.signing_mode = body.signing_mode;
      }
    }

    if (Object.keys(updates).length === 0) {
      return c.json({ success: true, changed: {}, envelope });
    }

    const updated = {
      ...envelope,
      ...updates,
      updated_at: new Date().toISOString(),
    };
    await kv.set(EsignKeys.envelope(envelopeId), updated);

    const { ip, userAgent } = getRequestMetadata(c);
    await logAuditEvent({
      envelopeId,
      actorType: 'sender_user',
      actorId: user.id,
      action: 'draft_settings_updated',
      ip,
      userAgent,
      email: user.email,
      metadata: { changed },
    });

    return c.json({ success: true, changed, envelope: updated });
  } catch (error: unknown) {
    log.error('Update draft settings error:', error);
    return authErrorResponse(error, 'Failed to update draft settings');
  }
});

export default envelopesRoutes;
