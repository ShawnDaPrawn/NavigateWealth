/**
 * POST /notifications/push/dispatch — send what is waiting in `push_outbox`.
 *
 * Called by Postgres, not a person: by `private.request_push_dispatch()` when
 * a delivered client email is turned into a push, and by the
 * `push-outbox-sweep` job while anything is due (migration
 * …_push_outbox). It authenticates the way every scheduled job does,
 * with the Vault-backed cron token (`server/cron-auth.ts`).
 *
 * For each row it claims, it checks the person may still be sent to (the
 * account is not closed or suspended), sends the kind, and
 * records what happened. A device that failed for a reason that may pass is
 * tried again with a growing wait, up to MAX_DISPATCH_ATTEMPTS; the devices
 * that already took it are remembered on the row and not sent to again.
 *
 * See docs/architecture/push-notifications.md.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { isPushKind } from '../../../shared/notifications/pushKinds.ts';
import type { FcmSender } from './fcm.ts';
import { sendPushToUser } from './push-service.ts';
import type { OutboxOutcome, PushOutboxItem, PushStore } from './push-store.ts';

export const DISPATCH_BATCH_SIZE = 50;
export const MAX_DISPATCH_ATTEMPTS = 3;

export interface DispatchDeps {
  store: () => PushStore;
  sender: () => FcmSender | null;
  log?: (message: string, detail?: Record<string, unknown>) => void;
  now?: () => number;
}

export interface DispatchSummary {
  claimed: number;
  sent: number;
  skipped: number;
  retrying: number;
  failed: number;
}

/** Minutes to wait before the next try: 2, 4, 8… */
export function retryDelayMs(attempts: number): number {
  return 2 ** Math.max(1, attempts) * 60 * 1000;
}

async function dispatchOne(
  deps: DispatchDeps,
  store: PushStore,
  sender: FcmSender | null,
  item: PushOutboxItem,
): Promise<OutboxOutcome> {
  if (!isPushKind(item.kind)) return { status: 'skipped', result: 'unknown_kind' };

  const gate = await store.recipientGate(item.user_id);
  if (gate.closed) return { status: 'skipped', result: 'account_closed' };

  // A retry sends only to the devices an earlier attempt did not reach, so a
  // person with a phone that failed and a browser that took it is not sent
  // the same notification twice.
  const delivered = new Set(item.delivered_device_ids);
  const sent = await sendPushToUser({ store, sender, log: deps.log }, item.user_id, item.kind, {
    ...(item.link ? { link: item.link } : {}),
    skipDeviceIds: [...delivered],
  });
  for (const id of sent.acceptedDeviceIds) delivered.add(id);
  const deliveredDeviceIds = [...delivered];
  const reached = deliveredDeviceIds.length;

  if (!sent.retry) {
    if (reached > 0) return { status: 'sent', result: `accepted:${reached}`, deliveredDeviceIds };
    if (sent.status === 'not_configured' || sent.status === 'no_devices') {
      return { status: 'skipped', result: sent.status };
    }
    // Every device refused it for good, and was revoked.
    return { status: 'failed', result: `rejected:${sent.revoked}` };
  }

  const reachedText = reached > 0 ? `accepted:${reached}, ` : '';
  if (item.attempts >= MAX_DISPATCH_ATTEMPTS) {
    // Sent, if anyone has it; the devices that never took it are in
    // push_delivery_log.
    return {
      status: reached > 0 ? 'sent' : 'failed',
      result: `${reachedText}failed after ${item.attempts} attempts`,
      deliveredDeviceIds,
    };
  }
  const now = deps.now?.() ?? Date.now();
  return {
    status: 'pending',
    result: `${reachedText}retrying after attempt ${item.attempts}`,
    nextAttemptAt: new Date(now + retryDelayMs(item.attempts)).toISOString(),
    deliveredDeviceIds,
  };
}

export async function dispatchDuePushes(deps: DispatchDeps): Promise<DispatchSummary> {
  const store = deps.store();
  const sender = deps.sender();
  const items = await store.claimOutbox(DISPATCH_BATCH_SIZE);
  const summary: DispatchSummary = {
    claimed: items.length,
    sent: 0,
    skipped: 0,
    retrying: 0,
    failed: 0,
  };

  for (const item of items) {
    let outcome: OutboxOutcome;
    try {
      outcome = await dispatchOne(deps, store, sender, item);
    } catch (error) {
      deps.log?.('push dispatch failed for an outbox row', {
        id: item.id,
        error: String(error),
      });
      outcome =
        item.attempts >= MAX_DISPATCH_ATTEMPTS
          ? { status: 'failed', result: 'error' }
          : {
              status: 'pending',
              result: 'error, retrying',
              nextAttemptAt: new Date(
                (deps.now?.() ?? Date.now()) + retryDelayMs(item.attempts),
              ).toISOString(),
            };
    }
    if (outcome.status === 'sent') summary.sent += 1;
    else if (outcome.status === 'skipped') summary.skipped += 1;
    else if (outcome.status === 'failed') summary.failed += 1;
    else summary.retrying += 1;
    try {
      await store.finishOutbox(item.id, outcome);
    } catch (error) {
      // The row stays 'sending' and is reclaimed in five minutes.
      deps.log?.('push_outbox update failed', { id: item.id, error: String(error) });
    }
  }
  return summary;
}

/**
 * Registered ABOVE the function's session guard, on purpose: Postgres has no
 * session. `cronGuard` is the only gate, and it refuses everything but the
 * cron token.
 */
export function registerDispatchRoute(
  app: Hono,
  cronGuard: MiddlewareHandler,
  deps: DispatchDeps,
): void {
  app.post('/notifications/push/dispatch', cronGuard, async (c) =>
    c.json(await dispatchDuePushes(deps)),
  );
}
