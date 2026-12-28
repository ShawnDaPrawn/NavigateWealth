/**
 * E-Signature Workflow Service
 * Orchestrates complex multi-step processes like envelope completion
 */

import {
  updateEnvelopeStatus,
  getEnvelopeDetails,
  getEnvelopeSigners,
  logAuditEvent,
} from './esign-services.ts';
import { generateCompletionCertificate } from './esign-certificates.ts';
import { PDFService } from './esign-pdf.service.ts';
import type { EsignSigner } from './esign-types.ts';
import { downloadDocument, uploadSignedDocument, calculateHash } from './esign-storage.ts';
import { sendEmail } from './email-service.ts';
import { shouldDeliverSenderEvent } from './esign-notification-prefs.ts';
import { enqueue as enqueueInAppNotification } from './esign-inapp-notifications.ts';
import { emitWebhookEvent } from './webhook-service.ts';
import {
  createEnvelopeCompleteEmail,
  createSigningCompleteEmail,
} from './esign-email-templates.ts';
import { createClient } from './supabase-sdk.ts';

import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { signAndProtectPdf } from './esign-pdf-protect.ts';
// P4.8 — completion of envelope N may need to trigger envelope N+1 in a
// packet run. The advancement helper is best-effort and never throws so
// the primary completion flow is unaffected by packet failures.
import { advancePacketRunFromCompletion } from './esign-packet-service.ts';
import * as kv from './kv_store.tsx';
import { EsignKeys } from './esign-keys.ts';
import type { EsignEnvelope, EsignEnvelopeDetails } from './esign-types.ts';
import { claimSignedCopy, documents } from './repositories/esign-documents-repository.ts';

const log = createModuleLogger('esign-workflow');

// Lazy Supabase client for admin operations (e.g. getUserById)
// Must NOT be top-level to avoid deployment crashes in edge functions.
const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

/** Steps 2 to 6 below: the certificate, the burn-in, the seal and the upload. */
async function storeSealedCopy(envelope: EsignEnvelopeDetails) {
  // 2. Generate Certificate
  // This also saves the certificate PDF to storage
  const certResult = await generateCompletionCertificate(envelope.id);
  if (!certResult.success || !certResult.pdfBuffer) {
    throw new Error(`Failed to generate certificate: ${certResult.error}`);
  }

  // 3. Prepare for Burn-in
  // Get original document
  const documentPath = envelope.document?.storage_path;
  if (!documentPath) throw new Error('Original document path not found');

  const originalPdfBuffer = await downloadDocument(documentPath);
  if (!originalPdfBuffer) throw new Error('Failed to download original document');

  // Get signers (for burn-in data)
  const signers = await getEnvelopeSigners(envelope.id);

  // Burn-in signatures
  const { pdfBuffer: burnedPdfBuffer } = await PDFService.burnIn(
    originalPdfBuffer,
    Array.isArray(envelope.fields) ? envelope.fields : [],
    signers,
  );

  // 4. Merge Certificate
  const finalPdfBuffer = await PDFService.mergeCertificate(burnedPdfBuffer, certResult.pdfBuffer);

  // 5. Apply digital signature (PKCS#7 cryptographic seal)
  // This embeds an invisible digital signature that Adobe Reader/Acrobat
  // will display in the Signature Panel. Any modification to the PDF
  // after this point will invalidate the signature.
  const sealed = await signAndProtectPdf(finalPdfBuffer, {
    reason: `All ${signers.length} signer(s) completed — document sealed`,
    envelopeId: envelope.id,
    envelopeTitle: envelope.title,
  });

  // Compute hash of the final sealed PDF so the /verify page can match it
  const hash = await calculateHash(sealed);

  // 6. Upload final artifact
  const { path, error } = await uploadSignedDocument(envelope.id, sealed);
  if (error) throw new Error(`Failed to upload signed document: ${error}`);

  return { sealed, signers, path, hash };
}

/** Put the seal in the history, and its hash where /verify looks. */
async function recordSeal(
  envelopeId: string,
  { sealed, signers, hash }: { sealed: Uint8Array; signers: EsignSigner[]; hash: string },
) {
  // Recorded only now that the sealed copy exists: the certificate of a later
  // attempt prints the time of the seal from this event.
  await logAuditEvent({
    envelopeId,
    actorType: 'system',
    action: 'digital_signature_applied',
    metadata: { signerCount: signers.length, pdfSizeBytes: sealed.length },
  });

  // Index the sealed hash so the public /verify page answers with a single
  // read instead of scanning every envelope. Best-effort: verification
  // falls back to the scan (and backfills this) if the write is lost.
  try {
    await kv.set(EsignKeys.verifyHashIndex(hash), {
      envelope_id: envelopeId,
      match_type: 'signed',
    });
  } catch (indexErr) {
    log.warn(`Verify index write failed for ${envelopeId}: ${getErrMsg(indexErr)}`);
  }
}

/**
 * Make the signed copy of an envelope that completed without one, the way
 * completion does. Nobody is told, and its status, dates and signers stay as
 * they are; the history says who had it made and when.
 *
 * Null when it could not be made, or when somebody else is making it now.
 */
export async function makeMissingSignedCopy(
  envelopeId: string,
  by: { actorId: string; email?: string; ip?: string; userAgent?: string },
): Promise<Uint8Array | null> {
  const claim = await claimSignedCopy(envelopeId);
  if (!claim) return null;
  try {
    const envelope = await getEnvelopeDetails(envelopeId);
    if (!envelope) return null;
    // Made by somebody else since this download asked for it.
    if (envelope.signed_document_path) return await downloadDocument(envelope.signed_document_path);

    const copy = await storeSealedCopy(envelope);
    if (!(await documents.addSignedCopy(envelopeId, copy.path, copy.hash))) return null;
    await recordSeal(envelopeId, copy);
    await logAuditEvent({
      envelopeId,
      actorType: 'sender_user',
      action: 'signed_copy_made_later',
      ...by,
    });
    return copy.sealed;
  } catch (error: unknown) {
    log.error(`The missing signed copy of envelope ${envelopeId} could not be made:`, error);
    return null;
  } finally {
    // The copy is safe by now; an unreleased claim lapses by itself.
    await claim.release().catch(() => log.warn(`Signed copy claim not released: ${envelopeId}`));
  }
}

/**
 * Complete an envelope:
 * 1. Stamp the completion time (the status stays `completing` until step 7)
 * 2. Generate Certificate
 * 3. Burn-in signatures to PDF
 * 4. Merge Certificate
 * 5. Apply digital signature (PKCS#7 seal) to prevent post-signing tampering
 * 6. Upload final artifact
 * 7. Update envelope with artifact path and sealed hash
 * 8. Email all parties with the signed document
 */
export async function completeEnvelope(
  envelopeId: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    log.info(`Starting completion workflow for envelope ${envelopeId}`);

    const envelope = await getEnvelopeDetails(envelopeId);
    if (!envelope) throw new Error('Envelope not found');

    // A retried job (its isolate dropped after the work was done but before
    // the queue was told) must not seal and mail everything a second time.
    if (
      envelope.status === 'completed' &&
      envelope.signed_document_path &&
      envelope.completion_notified_at
    ) {
      log.info(`Envelope ${envelopeId} already completed and notified — nothing to do`);
      return { success: true };
    }

    // 1. Stamp the completion time, which the certificate prints. The envelope
    // only becomes `completed` in step 7, once the sealed copy is stored: a
    // signer who pressed "Download Copy" before that was handed an unsealed
    // PDF, which the public /verify page does not recognise.
    // An envelope that ended before its job ran (recalled, declined) is refused
    // here, and must not be sealed or announced.
    if (envelope.status !== 'completed') {
      const live = await updateEnvelopeStatus(envelopeId, 'completing', {
        completed_at: envelope.completed_at ?? new Date().toISOString(),
      });
      if (!live) return { success: true };
    }

    // 2 to 6. Make the sealed copy and store it.
    const { sealed, signers, path, hash } = await storeSealedCopy(envelope);

    // 7. Update envelope with artifact path and sealed hash
    const stored = await updateEnvelopeStatus(envelopeId, 'completed', {
      signed_document_path: path,
      signed_document_hash: hash,
    });
    if (!stored) return { success: true };
    await recordSeal(envelopeId, { sealed, signers, hash });

    log.success(`Envelope ${envelopeId} completion workflow finished. Artifact: ${path}`);

    // 7.5 P4.8 — If the envelope was spawned from a packet run, advance
    //     the run so step N+1 sends automatically. We re-read the
    //     envelope record so we hit the canonical packet provenance
    //     instead of relying on the (possibly stale) `envelope`
    //     reference taken at the top of the workflow.
    try {
      const fresh = (await kv.get(EsignKeys.envelope(envelopeId))) as EsignEnvelope | null;
      if (fresh?.packet_run_id != null && typeof fresh.packet_step_index === 'number') {
        await advancePacketRunFromCompletion(
          envelopeId,
          fresh.packet_run_id,
          fresh.packet_step_index,
        );
      }
    } catch (packetErr) {
      log.warn(`Packet advancement failed for envelope ${envelopeId}: ${getErrMsg(packetErr)}`);
    }

    // 8. Email all parties with the signed document
    try {
      log.info(`Sending completion emails for envelope ${envelopeId}...`);

      const attachmentContent = btoa(Array.from(sealed, (b) => String.fromCharCode(b)).join(''));
      const attachmentName =
        envelope.document?.original_filename?.replace('.pdf', '_signed.pdf') ||
        'signed_document.pdf';

      const attachments = [
        {
          content: attachmentContent,
          filename: attachmentName,
          type: 'application/pdf',
          disposition: 'attachment',
        },
      ];

      // A provider can refuse an email without an error.
      const notReached: string[] = [];

      // Email Sender (Admin/User)
      let senderEmail = '';
      let senderName = 'Sender';
      if (envelope.created_by_user_id) {
        const { data: userData } = await getSupabase().auth.admin.getUserById(
          envelope.created_by_user_id,
        );
        senderEmail = userData?.user?.email || '';
        senderName =
          userData?.user?.user_metadata?.full_name ||
          userData?.user?.user_metadata?.name ||
          'Sender';
      }

      if (senderEmail) {
        const { html, text } = await createEnvelopeCompleteEmail({
          senderName: senderName,
          envelopeTitle: envelope.title,
          completedAt: new Date().toISOString(),
          signers: signers.map((s: EsignSigner) => ({
            name: s.name,
            signedAt: s.signed_at || new Date().toISOString(),
          })),
          downloadLink: 'https://www.navigatewealth.co/portal', // TODO: Deep link to envelope
        });

        // P5.2 — completion is terminal; `completion_only` senders MUST
        // still see it. Only `off` and `digest` affect it (and even
        // digest-mode gets a full email because completion carries the
        // signed document attachment that must land immediately).
        const decision = await shouldDeliverSenderEvent(
          envelope.created_by_user_id,
          'envelope.completed',
        );
        if (decision.mode === 'off') {
          log.info(`Completion email suppressed for ${senderEmail} (mode=off)`);
        } else {
          const sent = await sendEmail({
            kind: 'esign_staff_update',
            to: senderEmail,
            subject: `Completed: ${envelope.title}`,
            html,
            text,
            attachments,
          });
          if (!sent) notReached.push(senderEmail);
        }
      }

      // Email Signers
      for (const signer of signers) {
        if (!signer.email) continue;

        const { html, text } = await createSigningCompleteEmail({
          signerName: signer.name,
          envelopeTitle: envelope.title,
          signedAt: signer.signed_at || new Date().toISOString(),
          certificateAvailable: true,
        });

        const sent = await sendEmail({
          kind: 'esign_completed',
          to: signer.email,
          subject: `Completed: ${envelope.title}`,
          html,
          text,
          attachments,
        });
        if (!sent) notReached.push(signer.email);
      }

      if (notReached.length === 0) {
        log.success(`Completion emails sent for envelope ${envelopeId}`);
      } else {
        log.error('Completion emails were refused', { envelopeId, count: notReached.length });
        await logAuditEvent({
          envelopeId,
          actorType: 'system',
          action: 'email_failed',
          metadata: { event: 'envelope.completed', recipients: notReached },
        });
      }
      await updateEnvelopeStatus(envelopeId, 'completed', {
        completion_notified_at: new Date().toISOString(),
      });

      // P5.4 — fan-out envelope.completed to firm webhooks.
      void emitWebhookEvent({
        firmId: envelope.firm_id || 'standalone',
        eventType: 'envelope.completed',
        envelopeId,
        payload: {
          envelope: { id: envelope.id, title: envelope.title, status: 'completed' },
          signers: signers.map((s: EsignSigner) => ({
            id: s.id,
            name: s.name,
            email: s.email,
            signed_at: s.signed_at,
          })),
          completed_at: new Date().toISOString(),
        },
      });

      // P5.7 — bell-UI copy for the sender. Unconditional; the bell is
      // a complete log of envelope activity regardless of email prefs.
      if (envelope.created_by_user_id) {
        const unsent = notReached.filter((email) => email !== senderEmail);
        void enqueueInAppNotification({
          userId: envelope.created_by_user_id,
          type: 'envelope.completed',
          title: 'Envelope completed',
          body:
            `"${envelope.title}" was signed by all ${signers.length} recipient(s).` +
            (unsent.length > 0
              ? ` The signed copy could not be emailed to ${unsent.join(', ')}. Please send it to them.`
              : ''),
          envelopeId,
          metadata: { signer_count: signers.length },
        });
      }
    } catch (emailError) {
      log.error('Failed to send completion emails:', emailError);
      // Don't fail the workflow, just log it
      await logAuditEvent({
        envelopeId,
        actorType: 'system',
        action: 'email_failed',
        metadata: { error: String(emailError) },
      });
    }

    return { success: true };
  } catch (error: unknown) {
    log.error(`Completion workflow failed for envelope ${envelopeId}:`, error);

    const errMsg = getErrMsg(error);
    // Log failure
    await logAuditEvent({
      envelopeId,
      actorType: 'system',
      action: 'completion_failed',
      metadata: { error: errMsg },
    });

    return { success: false, error: errMsg };
  }
}
