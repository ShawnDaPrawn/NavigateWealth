/**
 * Campaigns: listing, creation, sending, and the scheduled processor.
 *
 * Split out of `communication-service.ts` (1,387 lines), a stateless class whose
 * `this.` only ever called a sibling method. The class remains as a facade with
 * field assignments; the logger keeps its channel name.
 */
import { createModuleLogger } from './stderr-logger.ts';
import { ValidationError, NotFoundError } from './error.middleware.ts';
import * as repo from './communication-repo.ts';
import type {
  Campaign,
  CampaignCreate,
  CampaignStatus,
  CommunicationChannel,
  ExternalContact,
} from './communication-types.ts';
import { resolveAdminDisplayNames, stripHtmlForSearch } from './communication-service-helpers.ts';
import type { SimpleClient } from './communication-service-helpers.ts';
import { getAllClients, sendMessage } from './communication-messaging.ts';
import { listSubscribers } from './newsletter-service.ts';
import {
  createCampaignOnce,
  moveCampaignFrom,
} from './repositories/communication-campaigns-repository.ts';
import { loadAttachments } from './communication-attachments.ts';
import { classifyDeliveryFailure } from './email-delivery-classification.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { scheduleProblem } from '../../../shared/communication/schedule.ts';
import { fillMergeFields, mergeFieldProblem } from '../../../shared/communication/mergeFields.ts';
import { escapeHtml } from './shared-validation-utils.ts';
import { getCampaignGroupLabel, getCampaignGroups } from './communication-group-selection.ts';

const log = createModuleLogger('communication-service');

/**
 * Attachment bytes one send may put on the wire, over all recipients. Each
 * email carries its own copy, and an Edge Function gets 2 s of CPU: past that
 * it is stopped part-way, with some clients emailed and some not.
 */
const MAX_SEND_ATTACHMENT_BYTES = 200 * 1024 * 1024;

export interface CampaignSenderOption {
  userId: string;
  label: string;
}

export async function enrichCampaignsWithCreatorNames(campaigns: Campaign[]): Promise<Campaign[]> {
  if (campaigns.length === 0) return campaigns;
  const nameMap = await resolveAdminDisplayNames(campaigns.map((c) => c.createdBy || 'system'));
  return campaigns.map((c) => {
    const key = (c.createdBy || 'system').trim();
    return {
      ...c,
      createdByName: nameMap.get(key) ?? (key === 'system' ? 'System' : key),
    };
  });
}

export function buildSenderOptions(rows: Campaign[]): CampaignSenderOption[] {
  const senderMap = new Map<string, string>();
  for (const c of rows) {
    const id = (c.createdBy || 'system').trim();
    const label = (c.createdByName || id).trim();
    if (!senderMap.has(id)) senderMap.set(id, label);
  }
  return [...senderMap.entries()]
    .map(([userId, label]) => ({ userId, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export interface CampaignFilters {
  search?: string;
  channel?: CommunicationChannel;
  recipientType?: 'single' | 'multiple' | 'group';
  createdBy?: string;
  status?: CampaignStatus;
  /** `direct` = individual client messages, `campaign` = Communication Centre sends. */
  origin?: 'campaign' | 'direct';
}

export async function listCampaignsFiltered(
  options: CampaignFilters & { page: number; limit: number },
): Promise<{
  campaigns: Campaign[];
  total: number;
  page: number;
  limit: number;
  senderOptions: CampaignSenderOption[];
}> {
  const page = Math.max(1, options.page);
  const limit = Math.min(100, Math.max(1, options.limit));

  const { rows, senderOptions } = await filterCampaignRows(options);
  const total = rows.length;
  const offset = (page - 1) * limit;
  const campaigns = rows.slice(offset, offset + limit);

  return { campaigns, total, page, limit, senderOptions };
}

/**
 * Every campaign row matching the filters, newest first, with the sender list
 * (built before filtering, so the dropdown keeps every sender). Shared by the
 * campaign list and the unified History (communication-history-unified.ts).
 */
export async function filterCampaignRows(
  options: CampaignFilters,
): Promise<{ rows: Campaign[]; senderOptions: CampaignSenderOption[] }> {
  const all = await repo.getAllCampaigns();
  let rows = await enrichCampaignsWithCreatorNames(all);
  rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const senderOptions = buildSenderOptions(rows);

  if (options.channel) {
    rows = rows.filter((c) => c.channel === options.channel);
  }

  if (
    options.recipientType === 'single' ||
    options.recipientType === 'multiple' ||
    options.recipientType === 'group'
  ) {
    rows = rows.filter((c) => c.recipientType === options.recipientType);
  }

  if (options.createdBy) {
    const want = options.createdBy.trim();
    rows = rows.filter((c) => (c.createdBy || 'system').trim() === want);
  }

  if (options.status) {
    rows = rows.filter((c) => c.status === options.status);
  }

  if (options.origin) {
    // Rows written before `origin` existed are all Communication Centre
    // campaigns, so an absent value reads as 'campaign'.
    rows = rows.filter((c) => (c.origin || 'campaign') === options.origin);
  }

  const q = options.search?.trim().toLowerCase();
  if (q) {
    rows = rows.filter((c) => {
      const subj = (c.subject || '').toLowerCase();
      const body = stripHtmlForSearch(c.bodyHtml || '');
      const name = (c.createdByName || '').toLowerCase();
      const byId = (c.createdBy || '').toLowerCase();
      const groupName = getCampaignGroupLabel(c).toLowerCase();
      return (
        subj.includes(q) ||
        body.includes(q) ||
        name.includes(q) ||
        byId.includes(q) ||
        groupName.includes(q)
      );
    });
  }

  return { rows, senderOptions };
}

export async function listCampaigns(options: { page: number; limit: number }): Promise<{
  campaigns: Campaign[];
  total: number;
  page: number;
  limit: number;
  senderOptions: CampaignSenderOption[];
}> {
  return await listCampaignsFiltered({
    page: options.page,
    limit: options.limit,
  });
}

export async function listAllCampaignsWithCreatorNames(): Promise<{
  campaigns: Campaign[];
  total: number;
  page: number;
  limit: number;
  senderOptions: CampaignSenderOption[];
}> {
  const all = await repo.getAllCampaigns();
  const enriched = await enrichCampaignsWithCreatorNames(all);
  enriched.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return {
    campaigns: enriched,
    total: enriched.length,
    page: 1,
    limit: enriched.length,
    senderOptions: buildSenderOptions(enriched),
  };
}

export async function getAllCampaigns(): Promise<Campaign[]> {
  return await repo.getAllCampaigns();
}

function assertAttachmentsFit(bytes: number, recipients: number): void {
  if (bytes * recipients <= MAX_SEND_ATTACHMENT_BYTES) return;
  const mb = Math.floor((MAX_SEND_ATTACHMENT_BYTES / recipients / 1024 / 1024) * 10) / 10;
  throw new ValidationError(
    `The attachments are too large for ${recipients} recipients, so nothing was sent. ` +
      `Keep them under ${mb} MB in total, or send to fewer clients at a time.`,
  );
}

/** Members of these groups as stored, each counted once however many groups they are in. */
async function countGroupMembers(groups: ReturnType<typeof getCampaignGroups>): Promise<number> {
  const everyone = groups.find((g) => g.id === 'sys_all');
  if (everyone) return Number(everyone.clientCount) || 0;
  const members = new Set<string>();
  for (const { id } of groups) {
    const group = await repo.getGroupById(id);
    for (const clientId of group?.clientIds ?? []) members.add(clientId);
    for (const { email } of group?.externalContacts ?? []) members.add(email.trim().toLowerCase());
  }
  return members.size;
}

/**
 * Save a message, ready to send or waiting for its time.
 *
 * The wizard gives each message an id and repeats it when a reply gets lost, so
 * the same message is saved once. It can be changed until it starts sending;
 * after that the stored row is the answer.
 */
export async function createCampaign(adminUserId: string, data: CampaignCreate): Promise<Campaign> {
  log.info('Creating campaign', { adminUserId, subject: data.subject });

  const problem = mergeFieldProblem(data.subject) ?? mergeFieldProblem(data.bodyHtml);
  if (problem) throw new ValidationError(problem);

  const existing = data.id ? await repo.getCampaignById(data.id) : null;
  if (existing && (existing.createdBy !== adminUserId || existing.origin === 'direct')) {
    throw new ValidationError('This message belongs to someone else. Start a new message.');
  }
  if (existing && existing.status !== 'draft' && existing.status !== 'scheduled') return existing;

  if (data.scheduling?.type === 'scheduled') {
    const problem = scheduleProblem(data.scheduling, new Date());
    if (problem) throw new ValidationError(problem);
    // Said now, while the admin is there to fix it. The send checks again
    // against the recipients it finds on the day.
    const bytes = (data.attachments || []).reduce((n, a) => n + (a.size || 0), 0);
    const recipients =
      data.recipientType === 'group'
        ? await countGroupMembers(getCampaignGroups(data))
        : (data.selectedRecipients?.length ?? 0);
    assertAttachmentsFit(bytes, recipients);
  }

  const campaign = repo.newCampaign({ ...data, createdBy: adminUserId });
  const saved = existing
    ? await moveCampaignFrom(existing.status, campaign)
    : await createCampaignOnce(campaign);
  // Another copy of this request got there first.
  if (!saved) return (await repo.getCampaignById(campaign.id)) ?? campaign;

  log.success('Campaign created', { campaignId: campaign.id });

  return campaign;
}

/**
 * A group's members at send time: its client ids and external contact emails.
 * Dynamic groups (with filter rules) are recalculated first so the campaign
 * goes to the latest matching clients (§12.3 downstream guards).
 */
async function resolveGroupMembersForSend(
  groupId: string,
  clients: SimpleClient[],
): Promise<{ clientIds: string[]; externalContacts: ExternalContact[] }> {
  if (groupId === 'sys_all') {
    return { clientIds: clients.map((c) => c.id), externalContacts: [] };
  }

  const group = await repo.getGroupById(groupId);
  if (!group) {
    throw new ValidationError('Group not found');
  }

  const hasFilters =
    group.filterConfig &&
    Object.values(group.filterConfig).some((v) =>
      Array.isArray(v) ? v.length > 0 : v !== undefined,
    );

  if (hasFilters) {
    try {
      log.info('Recalculating dynamic group before campaign send', { groupId: group.id });
      const { fetchMatcherClients } = await import('./communication-repo.ts');
      const { recalculateSingleGroupMembership } = await import('./group-matcher.ts');
      const matcherClients = await fetchMatcherClients();
      const recalculated = recalculateSingleGroupMembership(group, matcherClients);
      group.clientIds = (recalculated.clientIds || []) as string[];
      group.clientCount = group.clientIds.length + (group.externalContacts?.length || 0);
      await repo.saveGroup(group);
      log.success('Dynamic group recalculated for send', {
        groupId: group.id,
        memberCount: group.clientCount,
      });
    } catch (err) {
      log.error('Failed to recalculate group before send — using stale membership', err as Error);
    }
  }

  return {
    clientIds: group.clientIds || [],
    externalContacts: (group.externalContacts || []).filter((c) => c.email),
  };
}

export interface CampaignSendResult {
  success: boolean;
  /** `sending` when this message was already on its way. */
  status: CampaignStatus;
  sent: number;
  /** Everyone it was meant for; null while it is sending, or if it stopped part-way. */
  total: number | null;
  failureReason?: string;
}

function sendResult(campaign: Campaign): CampaignSendResult {
  return {
    success: campaign.status === 'completed' || campaign.status === 'partial',
    status: campaign.status,
    sent: campaign.stats?.sent ?? 0,
    total: campaign.stats?.total ?? null,
    failureReason: campaign.failureReason,
  };
}

/**
 * Send a message now. Safe to call again: the browser repeats a request whose
 * reply was lost, and that must report on the first send, not start another.
 */
export async function sendCampaign(
  campaignId: string,
  adminUserId: string,
): Promise<CampaignSendResult> {
  const campaign = await repo.getCampaignById(campaignId);

  if (!campaign) {
    throw new NotFoundError('Campaign not found');
  }

  // Direct sends are filed as campaign rows so they show up in the manager's
  // history (see sendDirectMessage). They are a record of something already
  // delivered, not a draft — re-"sending" one would silently mail the client
  // again.
  if (campaign.origin === 'direct') {
    throw new ValidationError(
      'This is a record of an individual communication that has already been sent, not a campaign',
    );
  }

  // A scheduled message belongs to the scheduler, which sends it once.
  if (campaign.status === 'scheduled' || campaign.status === 'cancelled') {
    throw new ValidationError(
      `This message is ${campaign.status}, so it cannot be sent from here.`,
    );
  }
  if (campaign.status !== 'draft') return sendResult(campaign);

  // Everything that can be refused is refused before the claim, so the message
  // stays a draft the admin can fix and send.
  const prepared = await prepareSend(campaign, await getAllClients());
  const now = new Date().toISOString();
  const claimed: Campaign = { ...campaign, status: 'sending', sendStartedAt: now, updatedAt: now };
  if (!(await moveCampaignFrom('draft', claimed))) {
    return sendResult((await repo.getCampaignById(campaignId)) ?? claimed);
  }
  return await runSend(claimed, adminUserId, prepared);
}

/** Send a claimed campaign to `clients` as they are today, and record the outcome. */
export async function deliverCampaign(
  campaign: Campaign,
  adminUserId: string,
  clients: SimpleClient[],
): Promise<CampaignSendResult> {
  return await runSend(campaign, adminUserId, await prepareSend(campaign, clients));
}

interface PreparedSend {
  recipients: SimpleClient[];
  externalContacts: ExternalContact[];
  attachments: Awaited<ReturnType<typeof loadAttachments>>;
}

const emailKey = (email: string) => email.trim().toLowerCase();

/**
 * Who gets the message, and its files. Sends nothing; throws when it cannot go.
 *
 * `clients` decides who is reached and at which address. What the campaign or
 * a group stored may be weeks old: accounts close and addresses change.
 */
async function prepareSend(campaign: Campaign, clients: SimpleClient[]): Promise<PreparedSend> {
  const campaignGroups = getCampaignGroups(campaign);

  log.info('Sending campaign', {
    campaignId: campaign.id,
    selectedGroups: campaignGroups.map((g) => g.id),
    recipientType: campaign.recipientType,
  });

  let recipientIds: string[] = [];
  let externalContacts: ExternalContact[] = [];

  if (campaign.recipientType === 'group' && campaignGroups.length > 0) {
    // Several groups may share members (a client can be in "Allan Gray
    // Clients" AND "Newsletter Contacts"); the union is de-duplicated so
    // nobody gets the same message twice.
    const ids = new Set<string>();
    const contacts = new Map<string, ExternalContact>();
    for (const ref of campaignGroups) {
      const members = await resolveGroupMembersForSend(ref.id, clients);
      for (const id of members.clientIds) ids.add(id);
      for (const contact of members.externalContacts) {
        const key = emailKey(contact.email);
        if (key && !contacts.has(key)) {
          contacts.set(key, { ...contact, email: contact.email.trim() });
        }
      }
    }
    recipientIds = [...ids];
    externalContacts = [...contacts.values()];

    if (recipientIds.length === 0 && externalContacts.length === 0) {
      throw new ValidationError(
        campaignGroups.length > 1 ? 'Selected groups have no members' : 'Group has no members',
      );
    }
  } else if (campaign.recipientType === 'multiple' && campaign.selectedRecipients) {
    recipientIds = [...new Set(campaign.selectedRecipients.map((r) => r.id))];
  } else if (campaign.recipientType === 'single' && campaign.selectedRecipients?.[0]) {
    recipientIds = [campaign.selectedRecipients[0].id];
  }

  const clientsById = new Map(clients.map((client) => [client.id, client]));
  const recipients = recipientIds.flatMap((id) => clientsById.get(id) ?? []);

  // A newsletter subscriber can be stored as an external contact AND be a
  // client (the legacy subscriber backfill adds them without matching
  // profiles). When the client is already a recipient they get the message —
  // and their portal copy — through the client loop, so drop the external
  // duplicate rather than emailing the same address twice.
  const clientEmails = new Set(recipients.map((client) => emailKey(client.email)));
  externalContacts = externalContacts.filter((c) => !clientEmails.has(emailKey(c.email)));

  // Every email to a contact who is not a client carries an unsubscribe link.
  // Using it stops the next message too, whichever group they are in.
  if (externalContacts.length > 0) {
    const left = (await listSubscribers()).filter((s) => !s.active && s.unsubscribedAt);
    const leftEmails = new Set(left.map((s) => emailKey(s.email)));
    externalContacts = externalContacts.filter((c) => !leftEmails.has(emailKey(c.email)));
  }

  if (recipients.length === 0 && externalContacts.length === 0) {
    throw new ValidationError('No recipients found for campaign');
  }

  const attachments = await loadAttachments(campaign.attachments || []);
  // Base64 is four characters for every three bytes.
  const attachmentBytes = attachments.reduce((n, a) => n + (a.content?.length ?? 0) * 0.75, 0);
  assertAttachmentsFit(attachmentBytes, recipients.length + externalContacts.length);

  return { recipients, externalContacts, attachments };
}

async function runSend(
  campaign: Campaign,
  adminUserId: string,
  { recipients, externalContacts, attachments }: PreparedSend,
): Promise<CampaignSendResult> {
  const campaignId = campaign.id;
  let sent = 0;
  let rejected = 0;
  let firstFailure: string | undefined;

  // Family members can share one mailbox. It gets the message once, unless the
  // merge fields make each copy different; every client keeps a portal copy.
  const delivered = new Set<string>();

  // Send to each client recipient (internal message + email)
  // Merge fields are resolved per-recipient via sendMessage
  for (const client of recipients) {
    try {
      const copy = JSON.stringify([
        emailKey(client.email),
        fillMergeFields(campaign.subject, client),
        fillMergeFields(campaign.bodyHtml, client),
      ]);

      const result = await sendMessage(adminUserId, {
        recipients: [client.id],
        subject: campaign.subject,
        content: campaign.bodyHtml,
        category: 'Campaign',
        senderName: 'Navigate Wealth',
        sendEmail: !!client.email && !delivered.has(copy),
        recipientEmail: client.email || undefined,
        recipientFirstName: client.firstName,
        recipientLastName: client.lastName,
        recipientPhone: client.phone,
        attachments,
        // Tags the per-recipient history entry as belonging to this campaign so
        // it is not mistaken for a standalone communication.
        campaignId,
      });

      // Count what actually got through, not merely what did not throw.
      // sendMessage swallows email failures by design (the portal copy is still
      // written), so the old `sent++` here counted rejected sends as successes
      // and every campaign finished 'completed'. A client without an address
      // has only the portal copy: no email went out, so that is not a send.
      if (!client.email) {
        firstFailure = firstFailure || 'No email address on file';
        log.warn('Recipient has no email address', { recipientId: client.id });
      } else if (result.status === 'completed' || result.results?.[0]?.emailStatus === 'sent') {
        // An email that went out counts even if its portal copy was not saved:
        // a message reported as not sent is offered for sending again.
        sent++;
        delivered.add(copy);
      } else {
        if (result.status === 'rejected') rejected++;
        firstFailure = firstFailure || result.failureReason;
        log.warn('Recipient did not receive campaign', {
          recipientId: client.id,
          status: result.status,
        });
      }
    } catch (error) {
      firstFailure = firstFailure || getErrMsg(error);
      log.error('Failed to send to recipient', error as Error, { recipientId: client.id });
    }
  }

  // Send to external contacts (direct email only — no internal message)
  if (externalContacts.length > 0) {
    const { sendEmail: sendEmailFn, createEmailTemplate: createEmailTemplateFn } =
      await import('./email-service.ts');

    for (const { email: extEmail, name = '' } of externalContacts) {
      try {
        const [firstName, ...rest] = name.trim().split(/\s+/);
        const values = { firstName, lastName: rest.join(' '), email: extEmail };
        const subject = fillMergeFields(campaign.subject, values);
        const unsubscribeLink = `https://www.navigatewealth.co/newsletter/unsubscribe?email=${encodeURIComponent(extEmail)}`;
        const html = createEmailTemplateFn(fillMergeFields(campaign.bodyHtml, values, 'html'), {
          title: escapeHtml(subject),
          unsubscribeLink,
        });

        // `throwOnError` for the same reason sendMessage sets it: without it a
        // provider rejection comes back as a bare `false` with no message, so an
        // invalid external address could never be classified terminal and an
        // external-only campaign could never reach the `rejected` status.
        await sendEmailFn({
          to: extEmail,
          subject,
          html,
          attachments: attachments.map((a) => ({
            content: a.content || '',
            filename: a.name,
            type: a.type || 'application/octet-stream',
            disposition: 'attachment',
          })),
          throwOnError: true,
          kind: 'campaign',
          batchId: campaign.id,
        });

        sent++;
      } catch (error) {
        const classified = classifyDeliveryFailure(error);
        if (classified.disposition === 'terminal') rejected++;
        firstFailure = firstFailure || classified.message;
        log.error('Failed to send to external contact', error as Error, {
          email: extEmail,
          disposition: classified.disposition,
        });
      }
    }
  }

  const totalRecipients = recipients.length + externalContacts.length;
  const failed = totalRecipients - sent;

  // Status now reflects the run. It used to be hardcoded 'completed', so a
  // campaign where every address bounced still showed a green badge in the
  // manager and nobody had any way to tell from the UI that it had not landed.
  const status: CampaignStatus =
    failed === 0
      ? 'completed'
      : sent > 0
        ? 'partial'
        : rejected === totalRecipients
          ? 'rejected'
          : 'failed';

  const finished = await repo.updateCampaign(campaignId, {
    status,
    failureReason: failed > 0 ? firstFailure : undefined,
    stats: {
      sent,
      failed,
      total: totalRecipients,
    },
  });

  log.success('Campaign send completed', { campaignId, sent, totalRecipients, status });

  return sendResult(finished);
}
