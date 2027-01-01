/**
 * Newsletter Studio — campaign service (CRUD, lifecycle, dashboard).
 *
 * A campaign is a PDF newsletter: title, description, the stored PDF and the
 * communication groups it goes to. The delivery engine lives in
 * newsletter-studio-processor.ts; audiences in newsletter-studio-audience.ts;
 * recipients/stats/click-through in newsletter-studio-engagement.ts; route
 * handlers in newsletter-studio-routes.ts stay thin dispatchers (§4.2).
 */

import { APIError, NotFoundError, ValidationError } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getStats as getSubscriberStats } from './newsletter-service.ts';
import {
  listAudienceLists,
  resolveAudience,
  resolveListNames,
} from './newsletter-studio-audience.ts';
import { RECIPIENT_FETCH_CHUNK, withCurrentReads } from './newsletter-studio-engagement.ts';
import {
  NewsletterPdfValidationError,
  removeNewsletterPdf,
  removeNewsletterPdfs,
  signedNewsletterPdfUrl,
  storeNewsletterPdf,
} from './newsletter-studio-storage.ts';
import {
  newsletterAudiences,
  newsletterCampaigns,
  newsletterProcessorState,
  newsletterRecipients,
  recipientRecordId,
  NEWSLETTER_PROCESSOR_STATE_ID,
} from './repositories/newsletter-studio-repository.ts';
import type {
  NewsletterCampaign,
  NewsletterCampaignAudience,
  NewsletterCampaignSource,
  NewsletterCampaignView,
  NewsletterDashboardSummary,
  NewsletterListView,
  NewsletterPdf,
} from './newsletter-studio-types.ts';
import { EDITABLE_CAMPAIGN_STATUSES } from './newsletter-studio-types.ts';
import {
  currentIssueMonth,
  publishCampaignToWebsite,
  refreshPublishedNewsletter,
  unpublishCampaignFromWebsite,
} from './newsletter-studio-publish.ts';
import { getErrMsg } from './shared-logger-utils.ts';

// Routes import the whole studio surface from here; the audience and
// engagement modules are implementation splits, not separate public APIs.
export {
  listAudienceLists,
  resolveAudience,
  SUBSCRIBER_LIST_ID,
} from './newsletter-studio-audience.ts';
export {
  currentIssueMonth,
  getPublishedNewsletter,
  listPublishedNewsletters,
  newsletterSlug,
  parseIssueMonth,
} from './newsletter-studio-publish.ts';
export {
  getCampaignRecipients,
  getCampaignStats,
  recordCampaignClick,
  RECIPIENT_FETCH_CHUNK,
  unsubscribeByRecipientToken,
} from './newsletter-studio-engagement.ts';

const log = createModuleLogger('newsletter-studio');

/** Campaign considered stuck when active with no progress for this long. */
export const CAMPAIGN_STUCK_THRESHOLD_MS = 180_000;

export const nowIso = () => new Date().toISOString();

// ── Campaign reads ───────────────────────────────────────────────────────────

/**
 * Fields a record written by the previous Newsletter Studio may still carry
 * under the unchanged `nlstudio:campaign:` namespace. Production held none
 * when the shape changed, but the namespace is shared, so every read maps
 * them rather than letting a search call `toLowerCase()` on `undefined`
 * (review finding).
 */
type LegacyCampaignFields = {
  name?: string;
  subject?: string;
  openCount?: number;
};

export function normalizeCampaignRecord(
  raw: NewsletterCampaign | (Partial<NewsletterCampaign> & LegacyCampaignFields),
): NewsletterCampaign {
  const record = raw as Partial<NewsletterCampaign> & LegacyCampaignFields;
  return {
    ...(record as NewsletterCampaign),
    title: record.title ?? record.name ?? record.subject ?? 'Untitled newsletter',
    description: record.description ?? '',
    fromName: record.fromName ?? 'Navigate Wealth',
    listIds: record.listIds ?? [],
    listNames: record.listNames ?? [],
    pdf: record.pdf ?? null,
    source: record.source ?? 'admin',
    sourceRef: record.sourceRef ?? null,
    reviewNotifiedAt: record.reviewNotifiedAt ?? null,
    readCount: record.readCount ?? record.openCount ?? 0,
    // Added when newsletters gained a website presence; records written before
    // that carry none of the three.
    issueMonth: record.issueMonth ?? currentIssueMonth(new Date(record.createdAt ?? Date.now())),
    publishToWebsite: record.publishToWebsite ?? true,
    website: record.website ?? null,
  };
}

/** Every campaign record, normalised — the one read path the processor and the studio share. */
export async function listCampaignRecords(): Promise<NewsletterCampaign[]> {
  const { items } = await newsletterCampaigns.list({ limit: 1000 });
  return items.map(normalizeCampaignRecord);
}

async function getCampaignOrThrow(id: string): Promise<NewsletterCampaign> {
  const campaign = await newsletterCampaigns.get(id);
  if (!campaign) throw new NotFoundError(`Campaign ${id} not found`);
  return normalizeCampaignRecord(campaign);
}

/**
 * Change a newsletter as it stands when it is written. The processor writes to the same
 * record while it sends, and so may a colleague. `make` throws where the change is no
 * longer allowed.
 */
async function changeCampaign(
  id: string,
  make: (campaign: NewsletterCampaign) => NewsletterCampaign,
): Promise<NewsletterCampaign> {
  const changed = await newsletterCampaigns.change(id, 'updatedAt', (stored) => ({
    ...make(normalizeCampaignRecord(stored)),
    updatedAt: nowIso(),
  }));
  if (!changed) throw new NotFoundError(`Campaign ${id} not found`);
  return changed;
}

function assertEditable(campaign: NewsletterCampaign, refusal: string): void {
  if (!EDITABLE_CAMPAIGN_STATUSES.includes(campaign.status)) {
    throw new ValidationError(`A ${campaign.status} ${refusal}`);
  }
}

function isCampaignStuck(campaign: NewsletterCampaign): boolean {
  if (campaign.status !== 'queued' && campaign.status !== 'sending') return false;
  const last = campaign.lastProgressAt || campaign.startedAt || campaign.updatedAt;
  if (!last) return false;
  return Date.now() - new Date(last).getTime() >= CAMPAIGN_STUCK_THRESHOLD_MS;
}

export function toCampaignView(campaign: NewsletterCampaign): NewsletterCampaignView {
  return {
    ...campaign,
    pendingCount: Math.max(campaign.recipientCount - campaign.processedCount, 0),
    stuck: isCampaignStuck(campaign),
  };
}

export interface CampaignListFilters {
  page?: number;
  limit?: number;
  status?: string;
  search?: string;
}

export type CampaignStatusCounts = Record<NewsletterCampaign['status'], number>;

export interface CampaignListResult {
  campaigns: NewsletterCampaignView[];
  total: number;
  page: number;
  limit: number;
  /**
   * Campaigns per status across the WHOLE (search-filtered) set, before the
   * status filter and pagination — what the list's status chips display.
   */
  statusCounts: CampaignStatusCounts;
}

const EMPTY_STATUS_COUNTS: CampaignStatusCounts = {
  draft: 0,
  scheduled: 0,
  queued: 0,
  sending: 0,
  paused: 0,
  finished: 0,
  cancelled: 0,
};

/**
 * Newest-first campaign listing with in-memory status/search filters.
 * One bounded repository page (max 1000) — same trade the communication
 * campaign history makes.
 */
export async function listCampaigns(
  filters: CampaignListFilters = {},
): Promise<CampaignListResult> {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(Math.max(1, filters.limit ?? 25), 100);

  let campaigns = (await listCampaignRecords()).sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1,
  );

  if (filters.search?.trim()) {
    const needle = filters.search.trim().toLowerCase();
    campaigns = campaigns.filter(
      (c) => c.title.toLowerCase().includes(needle) || c.description.toLowerCase().includes(needle),
    );
  }

  // Counted before the status filter so the chips stay accurate whichever
  // one is selected, and before pagination so they cover every campaign.
  const statusCounts: CampaignStatusCounts = { ...EMPTY_STATUS_COUNTS };
  for (const campaign of campaigns) {
    if (campaign.status in statusCounts) statusCounts[campaign.status]++;
  }

  // `status` may name several statuses, comma-separated ("queued,sending").
  const statuses = (filters.status ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== 'all');
  if (statuses.length > 0) {
    campaigns = campaigns.filter((c) => statuses.includes(c.status));
  }

  const total = campaigns.length;
  const start = (page - 1) * limit;
  const shown = await withCurrentReads(campaigns.slice(start, start + limit));
  return {
    campaigns: shown.map(toCampaignView),
    total,
    page,
    limit,
    statusCounts,
  };
}

export async function getCampaignView(id: string): Promise<NewsletterCampaignView> {
  return toCampaignView(await getCampaignOrThrow(id));
}

/** The campaign a routine hand-over already created, by its idempotency key. */
export async function findCampaignBySourceRef(
  sourceRef: string,
): Promise<NewsletterCampaign | null> {
  const items = await listCampaignRecords();
  return items.find((c) => c.source === 'routine' && c.sourceRef === sourceRef) ?? null;
}

// ── Campaign writes ──────────────────────────────────────────────────────────

export interface CreateCampaignInput {
  title: string;
  description: string;
  /** May be empty: a newsletter can go to the website without being emailed. */
  listIds: string[];
  /** 'YYYY-MM'; defaults to the current month. */
  issueMonth?: string;
  publishToWebsite?: boolean;
  source?: NewsletterCampaignSource;
  sourceRef?: string | null;
}

export async function createCampaign(
  input: CreateCampaignInput,
  createdBy: string,
): Promise<NewsletterCampaignView> {
  const listNames = await resolveListNames(input.listIds);
  const timestamp = nowIso();
  const campaign: NewsletterCampaign = {
    id: crypto.randomUUID(),
    title: input.title,
    description: input.description,
    fromName: 'Navigate Wealth',
    listIds: input.listIds,
    listNames,
    pdf: null,
    source: input.source ?? 'admin',
    sourceRef: input.sourceRef ?? null,
    reviewNotifiedAt: null,
    issueMonth: input.issueMonth ?? currentIssueMonth(),
    publishToWebsite: input.publishToWebsite ?? true,
    website: null,
    status: 'draft',
    scheduledAt: null,
    recipientCount: 0,
    sentCount: 0,
    failedCount: 0,
    processedCount: 0,
    progressPercent: 0,
    readCount: 0,
    statsRefreshedAt: null,
    createdBy,
    createdAt: timestamp,
    updatedAt: timestamp,
    startedAt: null,
    completedAt: null,
    lastProgressAt: null,
    lastError: null,
    lockId: null,
    lockExpiresAt: null,
  };
  await newsletterCampaigns.put(campaign.id, campaign);
  log.info('Campaign created', { campaignId: campaign.id, source: campaign.source });
  return toCampaignView(campaign);
}

export interface UpdateCampaignInput {
  title?: string;
  description?: string;
  listIds?: string[];
  issueMonth?: string;
  publishToWebsite?: boolean;
}

export async function updateCampaign(
  id: string,
  patch: UpdateCampaignInput,
): Promise<NewsletterCampaignView> {
  const refusal = 'newsletter can no longer be edited';
  assertEditable(await getCampaignOrThrow(id), refusal);
  const listNames = patch.listIds && (await resolveListNames(patch.listIds));

  const updated = await changeCampaign(id, (campaign) => {
    assertEditable(campaign, refusal);
    return {
      ...campaign,
      title: patch.title ?? campaign.title,
      description: patch.description ?? campaign.description,
      listIds: patch.listIds ?? campaign.listIds,
      listNames: listNames ?? campaign.listNames,
      issueMonth: patch.issueMonth ?? campaign.issueMonth,
      publishToWebsite: patch.publishToWebsite ?? campaign.publishToWebsite,
    };
  });
  // An edit to a newsletter already on the website has to reach the website.
  await refreshPublishedNewsletter(updated);
  return toCampaignView(updated);
}

/**
 * Store (or replace) the campaign's PDF. Only while still editable — the
 * processor reads `pdf` at delivery time, so swapping it under an active
 * send would put two different documents in one campaign's inboxes.
 */
export async function attachCampaignPdf(
  id: string,
  file: { bytes: Uint8Array; fileName: string },
): Promise<NewsletterCampaignView> {
  const refusal = "newsletter's PDF can no longer be changed";
  assertEditable(await getCampaignOrThrow(id), refusal);
  let pdf: NewsletterPdf;
  try {
    pdf = await storeNewsletterPdf({ campaignId: id, bytes: file.bytes, fileName: file.fileName });
  } catch (error) {
    if (error instanceof NewsletterPdfValidationError) throw new ValidationError(error.message);
    throw error;
  }
  const replaced = { pdf: null as NewsletterPdf | null };
  let updated: NewsletterCampaign;
  try {
    updated = await changeCampaign(id, (campaign) => {
      assertEditable(campaign, refusal);
      replaced.pdf = campaign.pdf;
      return { ...campaign, pdf };
    });
  } catch (error) {
    // It was sent or deleted while the file was on its way, so nothing will name this one.
    await removeNewsletterPdf(pdf.storagePath);
    throw error;
  }
  if (replaced.pdf) await removeNewsletterPdf(replaced.pdf.storagePath);

  // A published newsletter must not keep serving the document that was just
  // replaced. Re-publishing upserts the public object at the same path and
  // rebuilds the record from the new PDF, so the file, its name and its size
  // all move together and the slug does not (review finding).
  if (updated.website) {
    try {
      const website = await publishCampaignToWebsite(updated);
      updated = await changeCampaign(id, (campaign) => ({ ...campaign, website }));
    } catch (error) {
      log.error('Replaced the PDF but could not refresh the website copy', {
        campaignId: id,
        error: getErrMsg(error),
      });
      // Deliberately loud: the upload succeeded, so silence here would leave
      // visitors downloading the old document with nothing to act on.
      throw new ValidationError(
        'The PDF was replaced, but the copy on the website could not be refreshed. ' +
          'Press "Publish on the website" to try again.',
      );
    }
  }

  log.info('Campaign PDF stored', { campaignId: id, sizeBytes: pdf.sizeBytes });
  return toCampaignView(updated);
}

/** Short-lived signed URL for the admin's own preview of the PDF. */
export async function getCampaignPdfUrl(id: string): Promise<{ url: string; fileName: string }> {
  const campaign = await getCampaignOrThrow(id);
  if (!campaign.pdf) throw new NotFoundError('This newsletter has no PDF yet');
  return {
    url: await signedNewsletterPdfUrl(campaign.pdf.storagePath),
    fileName: campaign.pdf.fileName,
  };
}

/**
 * Put this newsletter on the public website (or refresh it there).
 *
 * Available in every status: a draft can go to the website without ever being
 * emailed, and a finished campaign can be published after the fact.
 */
export async function publishCampaign(
  id: string,
  patch: { issueMonth?: string } = {},
): Promise<NewsletterCampaignView> {
  const issue = patch.issueMonth ? { issueMonth: patch.issueMonth } : {};
  const website = await publishCampaignToWebsite({ ...(await getCampaignOrThrow(id)), ...issue });
  return toCampaignView(
    await changeCampaign(id, (campaign) => ({
      ...campaign,
      ...issue,
      website,
      publishToWebsite: true,
    })),
  );
}

/** Take this newsletter off the public website; the campaign itself is untouched. */
export async function unpublishCampaign(id: string): Promise<NewsletterCampaignView> {
  await unpublishCampaignFromWebsite(await getCampaignOrThrow(id));
  return toCampaignView(
    await changeCampaign(id, (campaign) => ({
      ...campaign,
      website: null,
      publishToWebsite: false,
    })),
  );
}

/** Draft/finished/cancelled campaigns can be deleted; active ones must be cancelled first. */
export async function deleteCampaign(id: string): Promise<void> {
  const campaign = await getCampaignOrThrow(id);
  if (!['draft', 'finished', 'cancelled'].includes(campaign.status)) {
    throw new ValidationError(
      `Stop the newsletter before deleting it (status: ${campaign.status})`,
    );
  }

  // The PDFs go first: if Storage refuses, the newsletter is left whole (its
  // recipients, their engagement and its place on the website) and the delete
  // can be tried again. Every step after it is safe to repeat. The whole
  // folder, so a PDF that a replace could not remove or an upload that was
  // never recorded goes too.
  try {
    await removeNewsletterPdfs(id);
  } catch {
    // removeNewsletterPdfs has logged Storage's own error.
    throw new APIError(
      "The newsletter's PDF could not be removed from storage, so the newsletter was not deleted. Please try again.",
      502,
      'NEWSLETTER_PDF_REMOVE_FAILED',
    );
  }
  await unpublishCampaignFromWebsite(campaign);
  const audience = await newsletterAudiences.get(id);
  if (audience) {
    for (let i = 0; i < audience.items.length; i += RECIPIENT_FETCH_CHUNK) {
      const chunk = audience.items.slice(i, i + RECIPIENT_FETCH_CHUNK);
      await Promise.all(
        chunk.map((item) => newsletterRecipients.remove(recipientRecordId(id, item.token))),
      );
    }
    await newsletterAudiences.remove(id);
  }
  await newsletterCampaigns.remove(id);
  log.info('Campaign deleted', { campaignId: id });
}

// ── Lifecycle transitions ────────────────────────────────────────────────────

function assertSendable(campaign: NewsletterCampaign, verb: string): void {
  if (!EDITABLE_CAMPAIGN_STATUSES.includes(campaign.status)) {
    throw new ValidationError(`A ${campaign.status} newsletter cannot be ${verb}`);
  }
  if (!campaign.pdf) {
    throw new ValidationError('Upload the newsletter PDF before sending');
  }
  // Deliberately checked here rather than at create time: a newsletter may be
  // created and published on the website without ever being emailed.
  if (campaign.listIds.length === 0) {
    throw new ValidationError('Pick an audience, or publish to the website only');
  }
}

/** Freeze the audience and hand the campaign to the processor. */
async function resolveAndQueue(campaign: NewsletterCampaign): Promise<NewsletterCampaignView> {
  // Resolving the audience reads groups, every client and every subscriber —
  // slow enough that an admin can cancel or edit the campaign while it runs.
  // Writing our pre-resolve copy back would resurrect a cancelled campaign or
  // send pre-edit content to a pre-edit audience (review finding), so each
  // write is made only on the record as it was last seen here, and the resolve
  // is abandoned if anything moved underneath it.
  const resolved = await resolveAudience(campaign.listIds);
  const timestamp = nowIso();
  let seen = campaign;
  const store = async (next: NewsletterCampaign) => {
    const held = { status: seen.status };
    if (!(await newsletterCampaigns.putIf(next.id, next, 'updatedAt', seen.updatedAt, held))) {
      return false;
    }
    seen = next;
    return true;
  };
  const abandoned = async () => {
    const latest = await newsletterCampaigns.get(campaign.id);
    log.info('Campaign changed while its audience was resolving — queue write abandoned', {
      campaignId: campaign.id,
      expectedStatus: campaign.status,
      actualStatus: latest?.status ?? 'deleted',
    });
    if (!latest) throw new NotFoundError(`Campaign ${campaign.id} not found`);
    return toCampaignView(latest);
  };

  if (resolved.items.length === 0) {
    const finished: NewsletterCampaign = {
      ...campaign,
      status: 'finished',
      recipientCount: 0,
      progressPercent: 100,
      completedAt: timestamp,
      updatedAt: timestamp,
      lastError: 'No eligible recipients in the selected audiences',
    };
    return (await store(finished)) ? toCampaignView(finished) : abandoned();
  }

  // Taken before the audience is stored. When the same newsletter is sent twice at one
  // moment, the second audience, with links of its own, would replace the one that is
  // being sent from, and everybody would get the newsletter again.
  if (!(await store({ ...campaign, updatedAt: timestamp }))) return abandoned();

  const audience: NewsletterCampaignAudience = {
    campaignId: campaign.id,
    items: resolved.items,
    resolvedAt: timestamp,
    excludedUnsubscribed: resolved.excludedUnsubscribed,
    excludedInvalid: resolved.excludedInvalid,
  };
  await newsletterAudiences.put(campaign.id, audience);

  const queued: NewsletterCampaign = {
    ...campaign,
    status: 'queued',
    recipientCount: resolved.items.length,
    sentCount: 0,
    failedCount: 0,
    processedCount: 0,
    progressPercent: 0,
    updatedAt: nowIso(),
    lastProgressAt: timestamp,
    lastError: null,
  };
  if (!(await store(queued))) return abandoned();
  log.info('Campaign queued', {
    campaignId: campaign.id,
    recipients: resolved.items.length,
    excludedUnsubscribed: resolved.excludedUnsubscribed,
  });
  return toCampaignView(queued);
}

export async function scheduleCampaign(
  id: string,
  scheduledAt: string,
): Promise<NewsletterCampaignView> {
  return toCampaignView(
    await changeCampaign(id, (campaign) => {
      assertSendable(campaign, 'scheduled');
      if (new Date(scheduledAt).getTime() <= Date.now()) {
        throw new ValidationError('scheduledAt must be in the future');
      }
      return { ...campaign, status: 'scheduled', scheduledAt };
    }),
  );
}

export async function sendCampaignNow(id: string): Promise<NewsletterCampaignView> {
  const campaign = await getCampaignOrThrow(id);
  assertSendable(campaign, 'sent');
  return resolveAndQueue(campaign);
}

/** Called by the processor for scheduled campaigns whose time has arrived. */
export async function promoteDueScheduledCampaign(
  campaign: NewsletterCampaign,
): Promise<NewsletterCampaignView> {
  // Re-read before promoting: the admin may have cancelled or edited between
  // the processor's listing and this call, and a stale overwrite would
  // resurrect the campaign.
  const fresh = await newsletterCampaigns.get(campaign.id);
  if (!fresh || fresh.status !== 'scheduled') return toCampaignView(fresh ?? campaign);
  return resolveAndQueue(fresh);
}

/** Put a sender-fault-paused campaign back in the queue once the cause is fixed. */
export async function resumeCampaign(id: string): Promise<NewsletterCampaignView> {
  return toCampaignView(
    await changeCampaign(id, (campaign) => {
      if (campaign.status !== 'paused') {
        throw new ValidationError(
          `Only a stopped newsletter can be retried (status: ${campaign.status})`,
        );
      }
      return { ...campaign, status: 'queued', lastProgressAt: nowIso() };
    }),
  );
}

export async function cancelCampaign(id: string): Promise<NewsletterCampaignView> {
  return toCampaignView(
    await changeCampaign(id, (campaign) => {
      if (!['scheduled', 'queued', 'sending', 'paused'].includes(campaign.status)) {
        throw new ValidationError(`A ${campaign.status} newsletter cannot be cancelled`);
      }
      return { ...campaign, status: 'cancelled', completedAt: nowIso() };
    }),
  );
}

// ── Dashboard ────────────────────────────────────────────────────────────────

export async function getDashboardSummary(): Promise<NewsletterDashboardSummary> {
  const [campaigns, subscriberStats, processor, lists] = await Promise.all([
    listCampaignRecords().then(withCurrentReads),
    getSubscriberStats().catch(() => null),
    newsletterProcessorState.get(NEWSLETTER_PROCESSOR_STATE_ID),
    listAudienceLists().catch(() => [] as NewsletterListView[]),
  ]);

  const byStatus = (status: NewsletterCampaign['status']) =>
    campaigns.filter((c) => c.status === status).length;

  return {
    subscribers: {
      total: subscriberStats?.totalSubscribers ?? 0,
      active: subscriberStats?.activeSubscribers ?? 0,
      pending: Math.max(
        (subscriberStats?.totalSubscribers ?? 0) - (subscriberStats?.confirmedSubscribers ?? 0),
        0,
      ),
      unsubscribed: Math.max(
        (subscriberStats?.confirmedSubscribers ?? 0) - (subscriberStats?.activeSubscribers ?? 0),
        0,
      ),
    },
    campaigns: {
      total: campaigns.length,
      draft: byStatus('draft'),
      awaitingReview: campaigns.filter((c) => c.status === 'draft' && c.source === 'routine')
        .length,
      scheduled: byStatus('scheduled'),
      active: byStatus('queued') + byStatus('sending') + byStatus('paused'),
      finished: byStatus('finished'),
      cancelled: byStatus('cancelled'),
    },
    delivery: {
      totalSent: campaigns.reduce((sum, c) => sum + c.sentCount, 0),
      totalFailed: campaigns.reduce((sum, c) => sum + c.failedCount, 0),
      totalRead: campaigns.reduce((sum, c) => sum + c.readCount, 0),
    },
    recentCampaigns: campaigns
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .slice(0, 5)
      .map(toCampaignView),
    processor,
    listCount: lists.length,
  };
}
