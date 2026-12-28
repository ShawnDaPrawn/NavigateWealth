/**
 * E-Signature Expiry Sweep Service
 *
 * Scans all active (sent/viewed/partially_signed) envelopes and transitions
 * those past their expiry date to `expired` status. One that everybody has
 * signed never expires: if its signed copy is still missing, it is queued again.
 *
 * Follows the dry-run-first pattern (§14.1):
 *   - dryRun=true  → reads + audits, no writes
 *   - dryRun=false → applies status transitions and notifies parties
 */

import * as kv from './kv_store.tsx';
import { EsignKeys } from './esign-keys.ts';
import {
  checkEnvelopeCompletion,
  getAuditTrail,
  getEnvelopeSigners,
  updateEnvelopeStatus,
  logAuditEvent,
} from './esign-services.ts';
import { enqueueCompletion, kickCompletionDrain } from './esign-completion-queue.ts';
import { sendEmail } from './email-service.ts';
import { createEnvelopeExpiredEmail } from './esign-email-templates.ts';
import { shouldDeliverSenderEvent, queueForDigest } from './esign-notification-prefs.ts';
import { emitWebhookEvent } from './webhook-service.ts';
import { enqueue as enqueueInAppNotification } from './esign-inapp-notifications.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import type { EsignEnvelope, EsignSigner } from './esign-types.ts';
import { createClient } from './supabase-sdk.ts';

const log = createModuleLogger('esign-expiry');

const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// Statuses that are eligible for automatic expiry
const EXPIRABLE_STATUSES: EsignEnvelope['status'][] = ['sent', 'viewed', 'partially_signed'];

/** The signed copy takes seconds, and its own retries take minutes. */
const STALLED_AFTER_MS = 60 * 60 * 1000;
/** After this many rounds of failed attempts, it is tried once a day. */
const MAX_ROUNDS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Everybody has signed and the signed copy is missing. The worker can stop
 * between the last signature and the queue, the queue can lose a job, and a job
 * that failed three times is dropped. Nothing tried again after that, and the
 * document was later marked as expired. It is never given up: what stops one
 * document, such as a sealing certificate that cannot be read, stops them all,
 * and they finish by themselves once it is put right.
 */
async function resumeCompletion(envelope: EsignEnvelope): Promise<void> {
  const untouchedFor = Date.now() - new Date(envelope.updated_at).getTime();
  if (untouchedFor < STALLED_AFTER_MS) return;
  const trail = await getAuditTrail(envelope.id);
  const rounds = trail.filter((e) => e.action === 'completion_dead_lettered').length;
  if (rounds >= MAX_ROUNDS && untouchedFor < DAY_MS) return;
  log.warn(`Envelope ${envelope.id} is fully signed but was never completed. Queued again.`);
  await enqueueCompletion(envelope.id);
  kickCompletionDrain();
}

export interface ExpirySweepResult {
  scannedCount: number;
  expiredCount: number;
  skippedCount: number;
  errors: Array<{ envelopeId: string; error: string }>;
  expired: Array<{
    envelopeId: string;
    title: string;
    status: string;
    expiresAt: string;
    signerCount: number;
    signedCount: number;
  }>;
  dryRun: boolean;
  durationMs: number;
}

/**
 * Run the expiry sweep.
 *
 * @param dryRun - If true (default), only report what would be expired. No writes.
 */
export async function runExpirySweep(dryRun = true): Promise<ExpirySweepResult> {
  const start = Date.now();
  log.info(`Starting expiry sweep (dryRun=${dryRun})...`);

  const result: ExpirySweepResult = {
    scannedCount: 0,
    expiredCount: 0,
    skippedCount: 0,
    errors: [],
    expired: [],
    dryRun,
    durationMs: 0,
  };

  try {
    // 1. Fetch all envelopes
    const allValues = await kv.getByPrefix(EsignKeys.PREFIX_ENVELOPE);

    // Filter for actual envelope objects (same guard as getAllEnvelopes)
    const envelopes = allValues.filter(
      (item: Record<string, unknown>) =>
        item &&
        typeof item === 'object' &&
        !Array.isArray(item) &&
        item.id &&
        item.status &&
        item.document_id &&
        // P6.8 — soft-deleted envelopes can't expire; they await purge.
        !item.deleted_at,
    ) as unknown as EsignEnvelope[];

    // 2. Filter to expirable statuses
    const candidates = envelopes.filter(
      (e) => e.status === 'completing' || (EXPIRABLE_STATUSES.includes(e.status) && e.expires_at),
    );

    result.scannedCount = candidates.length;
    const now = new Date();

    for (const envelope of candidates) {
      try {
        const fullySigned = await checkEnvelopeCompletion(envelope.id);
        if (fullySigned && !dryRun) await resumeCompletion(envelope);
        const expiresAt = new Date(envelope.expires_at!);
        if (fullySigned || expiresAt >= now) {
          result.skippedCount++;
          continue;
        }

        // Read first: once expired, the envelope is not looked at again, and a
        // failure after that point would lose its history entry and the notice.
        const signers = await getEnvelopeSigners(envelope.id);

        // 3. Transition to expired. The list above was read once, before every
        // earlier envelope's emails: this one may have been signed or recalled
        // since, and then it is not expired.
        if (
          !dryRun &&
          !(await updateEnvelopeStatus(
            envelope.id,
            'expired',
            { expired_at: now.toISOString() },
            EXPIRABLE_STATUSES,
          ))
        ) {
          result.skippedCount++;
          continue;
        }
        const signedCount = signers.filter((s: EsignSigner) => s.status === 'signed').length;

        result.expired.push({
          envelopeId: envelope.id,
          title: envelope.title,
          status: envelope.status,
          expiresAt: envelope.expires_at!,
          signerCount: signers.length,
          signedCount,
        });

        if (!dryRun) {
          // 4. Log audit event
          await logAuditEvent({
            envelopeId: envelope.id,
            actorType: 'system',
            action: 'envelope_expired_auto',
            metadata: {
              previousStatus: envelope.status,
              expiresAt: envelope.expires_at,
              signedCount,
              totalSigners: signers.length,
            },
          });

          // 5. Notify sender
          await notifyExpiry(envelope, signers, signedCount);
        }

        result.expiredCount++;
      } catch (err) {
        const errMsg = getErrMsg(err);
        log.error(`Error processing envelope ${envelope.id}: ${errMsg}`);
        result.errors.push({ envelopeId: envelope.id, error: errMsg });
      }
    }
  } catch (err) {
    log.error('Expiry sweep failed:', err);
    result.errors.push({ envelopeId: 'system', error: getErrMsg(err) });
  }

  result.durationMs = Date.now() - start;
  log.info(
    `Expiry sweep complete: scanned=${result.scannedCount}, expired=${result.expiredCount}, ` +
      `skipped=${result.skippedCount}, errors=${result.errors.length}, dryRun=${dryRun}, ` +
      `duration=${result.durationMs}ms`,
  );

  return result;
}

/**
 * Notify the sender that an envelope has expired.
 * Best-effort: failures are logged but do not block the sweep.
 */
async function notifyExpiry(
  envelope: EsignEnvelope,
  signers: EsignSigner[],
  signedCount: number,
): Promise<void> {
  try {
    if (!envelope.created_by_user_id) return;

    const { data: userData } = await getSupabase().auth.admin.getUserById(
      envelope.created_by_user_id,
    );
    const senderEmail = userData?.user?.email;
    if (!senderEmail) return;

    const senderName =
      userData?.user?.user_metadata?.full_name || userData?.user?.user_metadata?.name || 'there';

    const pendingSigners = signers
      .filter((s) => s.status !== 'signed')
      .map((s) => s.name)
      .join(', ');

    // P5.2 — respect the sender's notification preferences. Expiry is a
    // terminal event so it bypasses `completion_only` gating.
    const subject = `Expired: ${envelope.title}`;
    const digestText = `Envelope "${envelope.title}" has expired. ${signedCount} of ${signers.length} signers completed. Pending: ${pendingSigners || 'none'}.`;
    const decision = await shouldDeliverSenderEvent(
      envelope.created_by_user_id,
      'envelope.expired',
    );
    if (decision.deliver) {
      const { html, text } = await createEnvelopeExpiredEmail({
        senderName,
        envelopeId: envelope.id,
        envelopeTitle: envelope.title,
        expiredAt: envelope.expires_at!,
        signedCount,
        totalSigners: signers.length,
        pendingSigners,
      });
      await sendEmail({ to: senderEmail, subject, html, text, kind: 'esign_expired' });
      log.info(`Expiry notification sent to ${senderEmail} for envelope ${envelope.id}`);
    } else if (decision.digest) {
      await queueForDigest({
        userId: envelope.created_by_user_id,
        event: 'envelope.expired',
        envelopeId: envelope.id,
        envelopeTitle: envelope.title,
        subject,
        body: digestText,
      });
      log.info(`Expiry queued for digest for ${senderEmail}`);
    } else {
      log.info(`Expiry notification suppressed for ${senderEmail} (mode=${decision.mode})`);
    }

    // P5.4 — webhook fan-out. Always fires regardless of email prefs since
    // webhook subscriptions are configured separately from email digest
    // mode.
    void emitWebhookEvent({
      firmId: envelope.firm_id || 'standalone',
      eventType: 'envelope.expired',
      envelopeId: envelope.id,
      payload: {
        envelope: { id: envelope.id, title: envelope.title, status: 'expired' },
        signed_count: signedCount,
        total_signers: signers.length,
        pending_signers: signers
          .filter((s) => s.status !== 'signed')
          .map((s) => ({ id: s.id, name: s.name, email: s.email, status: s.status })),
      },
    });

    // P5.7 — bell-UI copy; mirrors webhook behaviour (always enqueue).
    if (envelope.created_by_user_id) {
      void enqueueInAppNotification({
        userId: envelope.created_by_user_id,
        type: 'envelope.expired',
        title: 'Envelope expired',
        body: `"${envelope.title}" expired before all recipients signed (${signedCount}/${signers.length}).`,
        envelopeId: envelope.id,
        metadata: { signed_count: signedCount, total_signers: signers.length },
      });
    }
  } catch (err) {
    log.error(`Failed to send expiry notification for envelope ${envelope.id}:`, err);
    // Best-effort — don't throw
  }
}
