/**
 * Scheduled campaigns: sending what is due, repeating a series, cancelling.
 *
 * Driven by the `communication-scheduled-send` pg_cron job, every minute and
 * only when a row is due. One message per call, so each gets the function's
 * whole CPU allowance; several due together go out a minute apart.
 *
 * Nobody may be emailed twice. A row leaves `scheduled` through one
 * conditional write, so of two overlapping calls only one sends it, and a send
 * that stopped part-way is marked failed for a person to look at, never
 * retried.
 */
import { createModuleLogger } from './stderr-logger.ts';
import { ValidationError, NotFoundError } from './error.middleware.ts';
import * as repo from './communication-repo.ts';
import {
  createCampaignOnce,
  listCampaignsByStatus,
  moveCampaignFrom,
} from './repositories/communication-campaigns-repository.ts';
import { deliverCampaign } from './communication-campaigns.ts';
import { getAllClients } from './communication-messaging.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { nextOccurrence } from '../../../shared/communication/schedule.ts';
import type { Campaign, CampaignStatus } from './communication-types.ts';

const log = createModuleLogger('communication-scheduler');

/** Longer than an Edge Function can live, so the send is certainly over. */
const STUCK_AFTER_MS = 15 * 60 * 1000;

/**
 * Selected clients as they are today: a client whose account was closed since
 * the message was scheduled is dropped, and a changed email address is used.
 */
async function withCurrentRecipients(campaign: Campaign): Promise<Campaign> {
  if (campaign.recipientType === 'group') return campaign;
  const clients = new Map((await getAllClients()).map((client) => [client.id, client]));
  return {
    ...campaign,
    selectedRecipients: campaign.selectedRecipients.flatMap((recipient) => {
      const client = clients.get(recipient.id);
      return client
        ? [
            {
              ...recipient,
              email: client.email,
              firstName: client.firstName,
              lastName: client.lastName || client.surname,
            },
          ]
        : [];
    }),
  };
}

/** File the next message of a series. Safe to call twice for the same row. */
async function scheduleNext(campaign: Campaign): Promise<void> {
  const claimedAt = campaign.sendStartedAt;
  if (!claimedAt) return;
  const scheduling = nextOccurrence(campaign.scheduling, new Date(claimedAt));
  if (!scheduling) return;
  const seriesId = campaign.scheduling.seriesId ?? campaign.id;
  const {
    stats: _stats,
    failureReason: _failureReason,
    sendStartedAt: _sendStartedAt,
    ...message
  } = campaign;
  const now = new Date().toISOString();
  await createCampaignOnce({
    ...message,
    id: `${seriesId}-r${scheduling.seriesStep}`,
    status: 'scheduled',
    scheduling: { ...scheduling, seriesId },
    createdAt: now,
    updatedAt: now,
  });
}

/** Mark sends that never finished, and keep their series going. */
async function closeStuckSends(now: Date): Promise<number> {
  let closed = 0;
  for (const campaign of await listCampaignsByStatus('sending')) {
    const startedAt = campaign.sendStartedAt ? new Date(campaign.sendStartedAt).getTime() : NaN;
    if (!(now.getTime() - startedAt > STUCK_AFTER_MS)) continue;
    await scheduleNext(campaign);
    const moved = await moveCampaignFrom('sending', {
      ...campaign,
      status: 'failed',
      failureReason:
        'The send stopped before it finished. Some clients may have received it: check before sending again.',
      updatedAt: now.toISOString(),
    });
    if (moved) {
      closed++;
      log.error('Scheduled campaign stopped part-way', undefined, { campaignId: campaign.id });
    }
  }
  return closed;
}

export interface ScheduledRunResult {
  /** The message this call sent, if one was due. */
  campaignId: string | null;
  status: CampaignStatus | null;
  sent: number;
  /** Due messages left for the next call. */
  remaining: number;
  stuck: number;
}

export async function processScheduledCampaigns(now = new Date()): Promise<ScheduledRunResult> {
  const stuck = await closeStuckSends(now);
  const dueAt = (campaign: Campaign) => new Date(campaign.scheduling?.startDate ?? NaN).getTime();
  const due = (await listCampaignsByStatus('scheduled'))
    .filter((campaign) => dueAt(campaign) <= now.getTime())
    .sort((a, b) => dueAt(a) - dueAt(b));

  for (const [index, row] of due.entries()) {
    // Read before the claim: if the client list cannot be loaded the message
    // stays scheduled and the next call tries again.
    const current = await withCurrentRecipients(row);
    const startedAt = now.toISOString();
    const claimed: Campaign = {
      ...row,
      status: 'sending',
      sendStartedAt: startedAt,
      updatedAt: startedAt,
    };
    // Lost to another call, or cancelled a moment ago.
    if (!(await moveCampaignFrom('scheduled', claimed))) continue;

    const remaining = due.length - index - 1;
    try {
      await scheduleNext(claimed);
      const result = await deliverCampaign(
        { ...claimed, selectedRecipients: current.selectedRecipients },
        row.createdBy,
      );
      log.success('Scheduled campaign sent', { campaignId: row.id, status: result.status });
      return { campaignId: row.id, status: result.status, sent: result.sent, remaining, stuck };
    } catch (error) {
      log.error('Scheduled campaign failed', error as Error, { campaignId: row.id });
      await repo.updateCampaign(row.id, { status: 'failed', failureReason: getErrMsg(error) });
      return { campaignId: row.id, status: 'failed', sent: 0, remaining, stuck };
    }
  }
  return { campaignId: null, status: null, sent: 0, remaining: 0, stuck };
}

/** Stop a scheduled message, and with it the rest of its series. */
export async function cancelScheduledCampaign(campaignId: string): Promise<Campaign> {
  const campaign = await repo.getCampaignById(campaignId);
  if (!campaign) throw new NotFoundError('Campaign not found');
  const cancelled: Campaign = {
    ...campaign,
    status: 'cancelled',
    updatedAt: new Date().toISOString(),
  };
  if (campaign.status !== 'scheduled' || !(await moveCampaignFrom('scheduled', cancelled))) {
    throw new ValidationError(
      'This message is no longer waiting to be sent, so it was not cancelled.',
    );
  }
  return cancelled;
}
