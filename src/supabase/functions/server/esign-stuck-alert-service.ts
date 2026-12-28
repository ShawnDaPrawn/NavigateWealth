/**
 * P7.2 — Stuck-envelope alerts.
 *
 * Scans all firms' open envelopes, identifies those that were sent
 * ≥ 7 days ago but have not been opened by any signer, and notifies
 * the sender (email + in-app bell + webhook). Each envelope only
 * alerts once per cooldown window (default 7 days) so the sender
 * isn't spammed every hour.
 *
 * Integration points:
 *   • Called by the reminder sweep scheduler.
 *   • Can be triggered manually via `POST /maintenance/stuck-alert-sweep`.
 *   • Respects the sender's notification preferences
 *     (`shouldDeliverSenderEvent`) — digest, completion-only and off
 *     senders get the bell and webhook, not the email.
 */

import * as kv from './kv_store.tsx';
import { EsignKeys } from './esign-keys.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { sendEmail } from './email-service.ts';
import { createStuckEnvelopeEmail } from './esign-email-templates.ts';
import { createClient } from './supabase-sdk.ts';
import { shouldDeliverSenderEvent } from './esign-notification-prefs.ts';
import { emitWebhookEvent } from './webhook-service.ts';
import { enqueue as enqueueInAppNotification } from './esign-inapp-notifications.ts';
import { logAuditEvent } from './esign-services.ts';
import type { EsignEnvelope, EsignSigner } from './esign-types.ts';

const log = createModuleLogger('esign-stuck-alerts');

/** How long a single envelope waits between stuck-alerts. */
const ALERT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
/** Envelopes must be this old (sent) before the first stuck-alert fires. */
const STUCK_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;

export interface StuckSweepResult {
  scanned: number;
  alerted: number;
  skippedCooldown: number;
  failed: number;
}

function getSupabase() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
}

function isEnvelopeRecord(item: unknown): item is EsignEnvelope {
  return (
    !!item &&
    typeof item === 'object' &&
    typeof (item as { id?: unknown }).id === 'string' &&
    typeof (item as { status?: unknown }).status === 'string'
  );
}

/**
 * When the sender was last told, if that is less than a cooldown ago. An alert
 * whose email was refused is kept as `{ at }`: the email is still to go out.
 */
async function lastAlert(envelopeId: string): Promise<{ at?: string; emailOwed: boolean }> {
  const stamp = (await kv.get(EsignKeys.stuckAlert(envelopeId))) as string | { at: string } | null;
  const at = typeof stamp === 'string' ? stamp : stamp?.at;
  if (!at || Date.now() - new Date(at).getTime() >= ALERT_COOLDOWN_MS) return { emailOwed: false };
  return { at, emailOwed: typeof stamp !== 'string' };
}

async function resolveSender(
  userId: string | undefined,
): Promise<{ email: string; name: string } | null> {
  if (!userId) return null;
  try {
    const { data } = await getSupabase().auth.admin.getUserById(userId);
    const email = data?.user?.email;
    if (!email) return null;
    const meta = data?.user?.user_metadata as Record<string, unknown> | undefined;
    const name =
      typeof meta?.full_name === 'string'
        ? (meta.full_name as string)
        : typeof meta?.name === 'string'
          ? (meta.name as string)
          : 'there';
    return { email, name };
  } catch (err) {
    log.warn(`Failed to resolve sender for user ${userId}: ${String(err)}`);
    return null;
  }
}

/** Emails the sender, unless they chose not to be. False when the email could not be sent. */
async function emailSender(
  envelope: EsignEnvelope,
  days: number,
  signerCount: number,
): Promise<boolean> {
  const senderId = envelope.created_by_user_id;
  const sender = await resolveSender(senderId);
  if (!sender || !senderId) return true;
  const decision = await shouldDeliverSenderEvent(senderId, 'envelope.stuck');
  if (!decision.deliver) return true;
  try {
    const { html, text } = await createStuckEnvelopeEmail({
      senderName: sender.name,
      envelopeId: envelope.id,
      envelopeTitle: envelope.title,
      days,
      signerCount,
    });
    return await sendEmail({
      to: sender.email,
      subject: `Reminder: "${envelope.title}" has been sitting unopened`,
      html,
      text,
      kind: 'esign_stuck_alert',
    });
  } catch (err) {
    log.error(`Stuck-alert email failed for envelope ${envelope.id}:`, err);
    return false;
  }
}

/**
 * Run the stuck-envelope sweep. Returns summary counts. Best-effort:
 * a single failure does not abort the sweep.
 */
export async function runStuckAlertSweep(): Promise<StuckSweepResult> {
  const all = await kv.getByPrefix(EsignKeys.PREFIX_ENVELOPE);
  const candidates = (all as unknown[]).filter(isEnvelopeRecord);
  const now = Date.now();

  let scanned = 0;
  let alerted = 0;
  let skippedCooldown = 0;
  let failed = 0;

  for (const envelope of candidates) {
    if (envelope.deleted_at) continue;
    if (!['sent', 'viewed', 'partially_signed'].includes(envelope.status)) continue;
    const sentAt = (envelope as { sent_at?: string }).sent_at;
    if (!sentAt) continue;
    const age = now - new Date(sentAt).getTime();
    if (age < STUCK_THRESHOLD_MS) continue;

    scanned += 1;

    try {
      const signerIdsRaw = await kv.get(EsignKeys.envelopeSigners(envelope.id));
      const signerIds: string[] = Array.isArray(signerIdsRaw) ? signerIdsRaw : [];
      const signers: EsignSigner[] = [];
      let opened = false;
      for (const id of signerIds) {
        const signer = await kv.get(EsignKeys.PREFIX_SIGNER + id);
        if (signer) {
          signers.push(signer);
          if (signer.viewed_at) opened = true;
        }
      }
      if (opened) continue;

      const last = await lastAlert(envelope.id);
      if (last.at && !last.emailOwed) {
        skippedCooldown += 1;
        continue;
      }

      const days = Math.floor(age / (24 * 60 * 60 * 1000));
      const senderId = envelope.created_by_user_id;
      const emailed = await emailSender(envelope, days, signers.length);

      // The bell, the webhook and the audit entry go out whatever became of the
      // email, and only once: a sweep that owes the email sends just that.
      if (!last.at) {
        if (senderId) {
          void enqueueInAppNotification({
            userId: senderId,
            type: 'envelope.stuck',
            title: 'Envelope still unopened',
            body: `"${envelope.title}" has been sitting for ${days} day${days === 1 ? '' : 's'} without being opened.`,
            envelopeId: envelope.id,
            metadata: { days_since_sent: days, signer_count: signers.length },
          });
        }

        void emitWebhookEvent({
          firmId: envelope.firm_id || 'standalone',
          eventType: 'envelope.stuck',
          envelopeId: envelope.id,
          payload: {
            envelope: { id: envelope.id, title: envelope.title, status: envelope.status },
            days_since_sent: days,
            signer_count: signers.length,
          },
        });

        await logAuditEvent({
          envelopeId: envelope.id,
          actorType: 'system',
          action: 'stuck_alert_emitted',
          metadata: { days_since_sent: days, signer_count: signers.length },
        });
      }

      const at = last.at ?? new Date().toISOString();
      await kv.set(EsignKeys.stuckAlert(envelope.id), emailed ? at : { at });
      if (emailed) alerted += 1;
      else failed += 1;
    } catch (err) {
      failed += 1;
      log.error(`Stuck-alert failed for envelope ${envelope.id}:`, err);
    }
  }

  log.info(
    `Stuck-alert sweep: scanned=${scanned} alerted=${alerted} cooldown=${skippedCooldown} failed=${failed}`,
  );
  return { scanned, alerted, skippedCooldown, failed };
}
