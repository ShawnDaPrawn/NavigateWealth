/**
 * E-Signature Workflow Service
 * Orchestrates complex multi-step processes like envelope completion
 */

import {
  updateEnvelopeStatus,
  getAuditTrail,
  getEnvelopeDetails,
  getEnvelopeSigners,
  logAuditEvent,
} from './esign-services.ts';
import { bytesToBase64 } from './base64.ts';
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

/** What the history calls the seal. */
const SEALED = 'digital_signature_applied';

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
    action: SEALED,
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
 * Steps 2 to 7 below: the sealed copy, stored and on the envelope's record.
 * Null when the envelope ended (recalled, declined) while it was being made.
 *
 * A run can be cut off after the copy was stored and before everybody was
 * emailed. The next run takes the stored copy: each seal has its own
 * fingerprint, so a second one left whoever had been emailed the first with a
 * document that the public /verify page did not know.
 */
async function sealOnce(envelope: EsignEnvelopeDetails) {
  const { id, signed_document_path: storedPath } = envelope;
  if (envelope.status === 'completed' && storedPath) {
    const sealed = await downloadDocument(storedPath);
    if (!sealed) throw new Error('The stored signed copy could not be read');
    const signers = await getEnvelopeSigners(id);
    const recorded = (await getAuditTrail(id)).some((e) => e.action === SEALED);
    if (!recorded) await recordSeal(id, { sealed, signers, hash: await calculateHash(sealed) });
    return { sealed, signers };
  }

  const { sealed, signers, path, hash } = await storeSealedCopy(envelope);
  const stored = await updateEnvelopeStatus(id, 'completed', {
    signed_document_path: path,
    signed_document_hash: hash,
  });
  if (!stored) return null;
  await recordSeal(id, { sealed, signers, hash });
  log.success(`Envelope ${id} sealed. Artifact: ${path}`);
  return { sealed, signers };
}

/** Who sent the document. The signers get their copy also when this cannot be read. */
async function senderOf(envelope: EsignEnvelope) {
  const nobody = { email: '', name: 'Sender' };
  if (!envelope.created_by_user_id) return nobody;
  try {
    const { data } = await getSupabase().auth.admin.getUserById(envelope.created_by_user_id);
    const { full_name: fullName, name } = data?.user?.user_metadata ?? {};
    return { email: data?.user?.email || '', name: fullName || name || nobody.name };
  } catch (error: unknown) {
    log.warn(`The sender of envelope ${envelope.id} could not be looked up: ${getErrMsg(error)}`);
    return nobody;
  }
}

/** Step 8. Everybody gets the signed copy once, also when a run is cut off half way. */
async function emailSignedCopy(
  envelope: EsignEnvelopeDetails,
  { sealed, signers }: { sealed: Uint8Array; signers: EsignSigner[] },
): Promise<void> {
  const { id: envelopeId, title, created_by_user_id: senderId } = envelope;
  log.info(`Sending completion emails for envelope ${envelopeId}...`);

  const attachments = [
    {
      content: bytesToBase64(sealed),
      filename:
        envelope.document?.original_filename?.replace('.pdf', '_signed.pdf') ||
        'signed_document.pdf',
      type: 'application/pdf',
      disposition: 'attachment',
    },
  ];
  const haveIt = new Set(envelope.copy_sent_to);
  // A provider can refuse an email without an error.
  const notReached: string[] = [];
  const send = async (
    who: string,
    kind: 'esign_completed' | 'esign_staff_update',
    to: string,
    mail: { html: string; text: string },
  ) => {
    if (!(await sendEmail({ kind, to, subject: `Completed: ${title}`, ...mail, attachments }))) {
      notReached.push(to);
      return;
    }
    haveIt.add(who);
    try {
      await documents.move(envelopeId, 'completed', { copy_sent_to: [...haveIt] });
    } catch (error: unknown) {
      log.warn(`Not noted who has the copy of envelope ${envelopeId}: ${getErrMsg(error)}`);
    }
  };

  // Email Sender (Admin/User)
  const sender = await senderOf(envelope);
  if (sender.email && !haveIt.has(senderId)) {
    // P5.2 — completion is terminal; `completion_only` senders MUST
    // still see it. Only `off` and `digest` affect it (and even
    // digest-mode gets a full email because completion carries the
    // signed document attachment that must land immediately).
    const decision = await shouldDeliverSenderEvent(senderId, 'envelope.completed');
    if (decision.mode === 'off') {
      log.info(`Completion email to the sender of ${envelopeId} suppressed (mode=off)`);
    } else {
      const mail = await createEnvelopeCompleteEmail({
        senderName: sender.name,
        envelopeId,
        envelopeTitle: title,
        completedAt: envelope.completed_at ?? new Date().toISOString(),
        signers: signers.map((s) => ({
          name: s.name,
          signedAt: s.signed_at || new Date().toISOString(),
        })),
      });
      await send(senderId, 'esign_staff_update', sender.email, mail);
    }
  }

  // Email Signers
  for (const signer of signers) {
    if (!signer.email || haveIt.has(signer.id)) continue;
    const mail = await createSigningCompleteEmail({
      signerName: signer.name,
      envelopeTitle: title,
      signedAt: signer.signed_at || new Date().toISOString(),
      certificateAvailable: true,
      isClient: !!signer.client_id,
    });
    await send(signer.id, 'esign_completed', signer.email, mail);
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

  // P5.4 — fan-out envelope.completed to firm webhooks.
  await emitWebhookEvent({
    firmId: envelope.firm_id || 'standalone',
    eventType: 'envelope.completed',
    envelopeId,
    payload: {
      envelope: { id: envelopeId, title, status: 'completed' },
      signers: signers.map((s) => ({
        id: s.id,
        name: s.name,
        email: s.email,
        signed_at: s.signed_at,
      })),
      completed_at: envelope.completed_at ?? new Date().toISOString(),
    },
  });

  // P5.7 — bell-UI copy for the sender. Unconditional; the bell is
  // a complete log of envelope activity regardless of email prefs.
  if (senderId) {
    const unsent = notReached.filter((email) => email !== sender.email);
    await enqueueInAppNotification({
      userId: senderId,
      type: 'envelope.completed',
      title: 'Envelope completed',
      body:
        `"${title}" was signed by all ${signers.length} recipient(s).` +
        (unsent.length > 0
          ? ` The signed copy could not be emailed to ${unsent.join(', ')}. Please send it to them.`
          : ''),
      envelopeId,
      metadata: { signer_count: signers.length },
    });
  }

  // Last: up to here, a run that is cut off is run again.
  await documents.move(envelopeId, 'completed', {
    completion_notified_at: new Date().toISOString(),
  });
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
 *
 * It can be run again after it was cut off anywhere. Two runs at the same
 * moment are kept apart by the queue.
 */
export async function completeEnvelope(
  envelopeId: string,
): Promise<{ success: boolean; error?: string }> {
  // What the history says when a run stops with an error.
  let failure = 'completion_failed';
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
    envelope.completed_at ??= new Date().toISOString();
    if (envelope.status !== 'completed') {
      const live = await updateEnvelopeStatus(envelopeId, 'completing', {
        completed_at: envelope.completed_at,
      });
      if (!live) return { success: true };
    }

    const copy = await sealOnce(envelope);
    if (!copy) return { success: true };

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

    // The signed copy is safe. An error while it is being emailed is a failed
    // job like any other, so that the rest of the people get theirs.
    failure = 'email_failed';
    await emailSignedCopy(envelope, copy);
    return { success: true };
  } catch (error: unknown) {
    log.error(`Completion workflow failed for envelope ${envelopeId}:`, error);

    const errMsg = getErrMsg(error);
    // Log failure
    await logAuditEvent({
      envelopeId,
      actorType: 'system',
      action: failure,
      metadata: { error: errMsg },
    });

    return { success: false, error: errMsg };
  }
}
