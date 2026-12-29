import { Hono } from 'npm:hono';
import { getAuthContext, requireAdmin } from './auth-mw.ts';
import { createModuleLogger } from './stderr-logger.ts';
import {
  getRequestMetadata,
  requireOwnedEnvelope,
  firmScopeResponse,
} from './esign-route-helpers.ts';
import { getAuditTrail, logAuditEvent } from './esign-services.ts';
import { inviteEverybody, NOBODY } from './esign-invitations.ts';
import { documentSender } from './esign-sender.ts';
import { documents as records } from './repositories/esign-documents-repository.ts';
import { downloadDocument } from './esign-storage.ts';
import { makeMissingSignedCopy } from './esign-workflow.ts';
import { buildEvidencePack } from './esign-evidence-export.ts';
import { getReminderConfig, setReminderConfig } from './esign-automation.ts';
import { corsResponseHeaders } from './cors-origin.ts';
import { attachmentHeader, signedCopyName } from './file-name-header.ts';
import { authErrorResponse } from './esign-auth-error-response.ts';
import { toCsv, UTF8_MARK } from '../../../shared/formatting/csv.ts';

const log = createModuleLogger('esign-sender-download-routes');

const app = new Hono();

/**
 * GET /envelopes/:envelopeId/download
 * Download completed envelope with signatures applied
 */
app.get('/envelopes/:envelopeId/download', async (c) => {
  try {
    // Authenticate
    const ctx = await getAuthContext(c);
    const envelopeId = c.req.param('envelopeId')!;

    // Ownership, not just authentication (S6): this returned any completed
    // envelope's signed PDF to any authenticated caller who knew its id.
    const envelope = await requireOwnedEnvelope(ctx.user, envelopeId);

    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }

    // Only allow download of completed envelopes
    if (envelope.status !== 'completed') {
      return c.json(
        {
          error: 'Only completed envelopes can be downloaded',
        },
        400,
      );
    }

    // The sealed copy, or nothing. A copy used to be built here when the stored
    // one could not be read: it had no seal, and /verify did not recognise it.
    // Only an envelope that never got one is given one, and only once: a second
    // copy would have another hash, and the first would no longer verify.
    const { signed_document_path: path } = envelope;
    const signedPdfBuffer = path
      ? await downloadDocument(path)
      : await makeMissingSignedCopy(envelopeId, {
          actorId: ctx.user.id,
          email: ctx.user.email,
          ...getRequestMetadata(c),
        });
    if (!signedPdfBuffer) {
      log.error(`No signed copy of envelope ${envelopeId} to hand over (${path ?? 'not stored'})`);
      return c.json(
        {
          error: `${path ? 'The signed copy could not be read' : 'The signed copy is not ready'}. Please try again in a few minutes. If it still fails, please report it.`,
        },
        503,
      );
    }

    return new Response(signedPdfBuffer as unknown as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': attachmentHeader(
          signedCopyName(envelope.document?.original_filename),
        ),
      },
    });
  } catch (error: unknown) {
    log.error('❌ Download envelope error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to download envelope');
  }
});

/**
 * GET /envelopes/:envelopeId/evidence-pack
 * P6.7 — download a ZIP bundling the signed PDF, certificate, audit
 * trail, manifest, consent copy, and every attachment. Admin-only.
 */
app.get('/envelopes/:envelopeId/evidence-pack', requireAdmin, async (c) => {
  try {
    const ctx = await getAuthContext(c);
    const envelopeId = c.req.param('envelopeId')!;

    // Ownership (S6). The hand-rolled P6.9 check this replaces waved through
    // any envelope with no firm_id — the 'standalone' shortcut.
    const envelope = await requireOwnedEnvelope(ctx.user, envelopeId);
    if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

    const pack = await buildEvidencePack(envelopeId);
    if (!pack) return c.json({ error: 'Envelope not found' }, 404);

    await logAuditEvent({
      envelopeId,
      actorType: 'sender_user',
      actorId: ctx.user.id,
      action: 'evidence_pack_exported',
      email: ctx.user.email || 'admin@system',
      metadata: { bytes: pack.zip.length, filename: pack.filename },
    });

    return new Response(pack.zip as unknown as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': attachmentHeader(pack.filename),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    log.error('Evidence pack export error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to build evidence pack');
  }
});

// ==================== REMINDER CONFIG ROUTES ====================

/**
 * GET /envelopes/:envelopeId/reminder-config
 * Get reminder configuration for an envelope
 */
app.get('/envelopes/:envelopeId/reminder-config', requireAdmin, async (c) => {
  try {
    const ctx = await getAuthContext(c);
    const envelopeId = c.req.param('envelopeId')!;
    // Ownership before configuration (S6).
    const envelope = await requireOwnedEnvelope(ctx.user, envelopeId);
    if (!envelope) return c.json({ error: 'Envelope not found' }, 404);
    const config = await getReminderConfig(envelopeId);
    return c.json({ config });
  } catch (error: unknown) {
    log.error('Get reminder config error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to get reminder config');
  }
});

/**
 * PUT /envelopes/:envelopeId/reminder-config
 * Update reminder configuration for an envelope
 */
app.put('/envelopes/:envelopeId/reminder-config', requireAdmin, async (c) => {
  try {
    const ctx = await getAuthContext(c);
    const user = ctx.user;
    const envelopeId = c.req.param('envelopeId')!;

    const body = await c.req.json();
    const {
      auto_remind,
      schedule,
      remind_interval_days,
      max_reminders,
      remind_before_expiry_days,
      escalation_offsets_days,
    } = body;

    // Ownership before mutation (S6), as the GET beside it already does. This
    // rewrote the reminder schedule of any envelope id it was given.
    const envelope = await requireOwnedEnvelope(user, envelopeId);
    if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

    await setReminderConfig(envelopeId, {
      ...(auto_remind !== undefined && { auto_remind }),
      ...(schedule !== undefined && schedule !== null && { schedule }),
      ...(remind_interval_days !== undefined && { remind_interval_days }),
      ...(max_reminders !== undefined && { max_reminders }),
      ...(remind_before_expiry_days !== undefined && { remind_before_expiry_days }),
      ...(Array.isArray(escalation_offsets_days) && { escalation_offsets_days }),
    });

    const { ip, userAgent } = getRequestMetadata(c);
    await logAuditEvent({
      envelopeId,
      actorType: 'sender_user',
      actorId: user.id,
      action: 'reminder_config_updated',
      ip,
      userAgent,
      email: user.email,
      metadata: body,
    });

    const updated = await getReminderConfig(envelopeId);
    return c.json({ config: updated });
  } catch (error: unknown) {
    log.error('Update reminder config error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to update reminder config');
  }
});

/**
 * PATCH /envelopes/:envelopeId/signing-mode
 * Update signing mode (sequential/parallel) for an envelope
 */
app.patch('/envelopes/:envelopeId/signing-mode', requireAdmin, async (c) => {
  try {
    const ctx = await getAuthContext(c);
    const user = ctx.user;
    const envelopeId = c.req.param('envelopeId')!;

    const body = await c.req.json();
    const { signing_mode } = body;

    if (!signing_mode || !['sequential', 'parallel'].includes(signing_mode)) {
      return c.json({ error: 'signing_mode must be "sequential" or "parallel"' }, 400);
    }

    // Ownership before mutation (S6).
    const envelope = await requireOwnedEnvelope(user, envelopeId);
    if (!envelope) {
      return c.json({ error: 'Envelope not found' }, 404);
    }

    // Only allow changing mode on draft or sent envelopes
    if (!['draft', 'sent'].includes(envelope.status)) {
      return c.json(
        { error: `Cannot change signing mode for envelope with status: ${envelope.status}` },
        400,
      );
    }

    const was = await records.setSigningMode(envelopeId, signing_mode);
    if (!was) {
      return c.json({ error: 'The document has moved on. Reload to see where it stands.' }, 409);
    }
    const from = was.signing_mode || 'sequential';
    if (from === signing_mode) return c.json({ success: true, signing_mode, ...NOBODY });

    const request = getRequestMetadata(c);
    await logAuditEvent({
      envelopeId,
      actorType: 'sender_user',
      actorId: user.id,
      action: 'signing_mode_changed',
      ...request,
      email: user.email,
      metadata: { from, to: signing_mode },
    });

    // Sent one after the other, only the first signer has an invitation. The
    // others get theirs now, or "any order" would leave them waiting for good.
    const invitations =
      was.status === 'sent' && signing_mode === 'parallel'
        ? await inviteEverybody(was, { senderName: (await documentSender(user.id)).name, request })
        : NOBODY;
    return c.json({ success: true, signing_mode, ...invitations });
  } catch (error: unknown) {
    log.error('Update signing mode error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to update signing mode');
  }
});

// ==================== PHASE 3: AUDIT TRAIL EXPORT ====================

/**
 * GET /envelopes/:envelopeId/audit/export
 * Export audit trail as CSV.
 */
app.get('/envelopes/:envelopeId/audit/export', requireAdmin, async (c) => {
  try {
    const ctx = await getAuthContext(c);
    const envelopeId = c.req.param('envelopeId')!;

    // An exported audit trail names every signer, their IPs and timestamps.
    // Ownership first (S6).
    const envelope = await requireOwnedEnvelope(ctx.user, envelopeId);
    if (!envelope) return c.json({ error: 'Envelope not found' }, 404);

    const events = await getAuditTrail(envelopeId);
    if (!events || events.length === 0) {
      return c.json({ error: 'No audit events found' }, 404);
    }

    // Build CSV
    const headers = ['Timestamp', 'Action', 'Actor Type', 'Actor Email', 'IP Address', 'Details'];
    const rows = (events as unknown as Record<string, unknown>[])
      .sort(
        (a: Record<string, unknown>, b: Record<string, unknown>) =>
          new Date(String(a.at || a.created_at || 0)).getTime() -
          new Date(String(b.at || b.created_at || 0)).getTime(),
      )
      .map((e: Record<string, unknown>) => {
        const timestamp = String(e.at || e.created_at || '');
        const action = String(e.action || '')
          .replace(/_/g, ' ')
          .toUpperCase();
        const actorType = String(e.actor_type || '');
        const actorEmail = String(e.email || '');
        const ip = String(e.ip || '');
        const details = e.metadata ? JSON.stringify(e.metadata) : '';
        return [timestamp, action, actorType, actorEmail, ip, details];
      });

    const csv = UTF8_MARK + toCsv([headers, ...rows]);

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': attachmentHeader(`audit-trail-${envelopeId.slice(0, 8)}.csv`),
        // Allow-list, not '*' — this CSV is a signing audit trail (signer
        // emails, IP addresses). The method/header lines the '*' came with are
        // preflight concerns and are answered by the cors() middleware in
        // create-app.ts; a response to an actual GET does not need them.
        ...corsResponseHeaders(c.req.header('origin')),
      },
    });
  } catch (error: unknown) {
    log.error('Audit export error:', error);
    const forbidden = firmScopeResponse(c, error);
    if (forbidden) return forbidden;
    return authErrorResponse(error, 'Failed to export audit trail');
  }
});

export default app;
