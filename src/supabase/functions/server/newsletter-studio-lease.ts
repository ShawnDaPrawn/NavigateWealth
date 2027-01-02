/**
 * Newsletter Studio — the advisory campaign lease.
 *
 * Optimistic write → settle → read-back, identical in spirit to the
 * publications jobs engine. Split out of the processor (§20.1).
 *
 * Every write here goes through `change()`: an admin can press "cancel" between the read
 * and the write, and a record written back whole would put the newsletter in the queue again.
 */

import { createModuleLogger } from './stderr-logger.ts';
import { sleep } from './publications-notification-state.ts';
import { nowIso } from './newsletter-studio-service.ts';
import { newsletterCampaigns } from './repositories/newsletter-studio-repository.ts';
import { ACTIVE_CAMPAIGN_STATUSES } from './newsletter-studio-types.ts';
import type { NewsletterCampaign } from './newsletter-studio-types.ts';
import { getErrMsg } from './shared-logger-utils.ts';

const log = createModuleLogger('newsletter-studio-lease');

export const CAMPAIGN_LOCK_TTL_MS = 60_000;
export const CAMPAIGN_LOCK_SETTLE_MS = 80;
/** How often an in-flight batch renews the lease it holds. */
export const LEASE_HEARTBEAT_MS = 20_000;

const leaseEnd = () => new Date(Date.now() + CAMPAIGN_LOCK_TTL_MS).toISOString();

export async function acquireCampaignLease(
  scanned: NewsletterCampaign,
): Promise<NewsletterCampaign | null> {
  // The scan can be minutes old once an earlier newsletter has gone out. Claim
  // the record as it is now, so a cancel written since then stands.
  const current = await newsletterCampaigns.get(scanned.id);
  if (!current || !ACTIVE_CAMPAIGN_STATUSES.includes(current.status)) return null;
  const campaign: NewsletterCampaign = { ...scanned, ...current };
  const expiresAt = campaign.lockExpiresAt ? new Date(campaign.lockExpiresAt).getTime() : 0;
  if (campaign.lockId && expiresAt > Date.now()) return null;

  const claimed: NewsletterCampaign = {
    ...campaign,
    status: campaign.status === 'queued' ? 'sending' : campaign.status,
    startedAt: campaign.startedAt || nowIso(),
    updatedAt: nowIso(),
    lockId: crypto.randomUUID(),
    lockExpiresAt: leaseEnd(),
  };
  if (!(await newsletterCampaigns.putIf(campaign.id, claimed, 'updatedAt', campaign.updatedAt))) {
    return null;
  }
  await sleep(CAMPAIGN_LOCK_SETTLE_MS);

  const latest = await newsletterCampaigns.get(campaign.id);
  if (!latest || latest.lockId !== claimed.lockId) return null;
  return latest;
}

const isActive = (campaign: NewsletterCampaign) =>
  ACTIVE_CAMPAIGN_STATUSES.includes(campaign.status);

/**
 * Give the lease back, on the LATEST stored record, never this tick's copy: an admin
 * cancel written while the processor held the lease must survive the write (review
 * finding). An admin-written non-active status always wins over `fallbackStatus`, and a
 * newsletter that was deleted meanwhile stays deleted.
 */
export async function releaseCampaignSafely(
  campaign: NewsletterCampaign,
  fallbackStatus: NewsletterCampaign['status'],
  updates: Partial<NewsletterCampaign> = {},
): Promise<NewsletterCampaign | null> {
  return newsletterCampaigns.change(campaign.id, 'updatedAt', (latest) => ({
    ...latest,
    ...updates,
    status: isActive(latest) ? fallbackStatus : latest.status,
    updatedAt: nowIso(),
    lockId: null,
    lockExpiresAt: null,
  }));
}

/**
 * Persist delivery counters onto the LATEST record for the same reason.
 * Returns the merged record and whether the admin halted the campaign while
 * the batch was in flight — the caller must stop delivering when it did.
 */
export async function persistProgress(
  campaign: NewsletterCampaign,
  counters: Pick<
    NewsletterCampaign,
    'sentCount' | 'failedCount' | 'processedCount' | 'progressPercent'
  >,
): Promise<{ campaign: NewsletterCampaign; halted: boolean }> {
  const merged = await newsletterCampaigns.change(campaign.id, 'updatedAt', (latest) => ({
    ...latest,
    ...counters,
    lastProgressAt: nowIso(),
    updatedAt: nowIso(),
    lockId: isActive(latest) ? campaign.lockId : null,
    lockExpiresAt: isActive(latest) ? leaseEnd() : null,
  }));
  return { campaign: merged ?? campaign, halted: !merged || !isActive(merged) };
}

/**
 * Run `work` while renewing the campaign's lease in the background, so a batch
 * that runs long cannot have its lease expire underneath it and be reclaimed
 * by a second worker (review finding). The heartbeat only ever extends
 * `lockExpiresAt` for the lease we still hold: if another worker has taken it,
 * or an admin halted the campaign, it stops renewing and leaves the record
 * alone.
 */
export async function withLeaseHeartbeat<T>(
  campaign: NewsletterCampaign,
  work: () => Promise<T>,
): Promise<T> {
  const timer = setInterval(() => {
    void (async () => {
      try {
        await newsletterCampaigns.change(campaign.id, 'updatedAt', (latest) =>
          latest.lockId === campaign.lockId && isActive(latest)
            ? { ...latest, lockExpiresAt: leaseEnd() }
            : null,
        );
      } catch (error) {
        log.warn('Lease heartbeat failed', {
          campaignId: campaign.id,
          error: getErrMsg(error),
        });
      }
    })();
  }, LEASE_HEARTBEAT_MS);

  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
