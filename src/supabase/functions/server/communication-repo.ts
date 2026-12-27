/**
 * Communication Module — Repository Layer
 *
 * Data access for groups, campaigns, and group member caches.
 * §4.2 — Thin data access; business logic belongs in the service layer.
 * §5.4 — KV key naming: communication:{entity}:{id}
 */

import type {
  Group,
  GroupCreate,
  Campaign,
  CampaignCreate,
  CachedRecipient,
} from './communication-types.ts';
import * as kv from './kv_store.tsx';
import { filledRules, hasRules } from '../../../shared/communication/groupRules.ts';
import { fetchMatcherClients, withCurrentMembers } from './communication-group-members.ts';
import { recalculateGroupMembership } from './group-matcher.ts';
import type { MatcherClient } from './group-matcher.ts';
import { createModuleLogger } from './stderr-logger.ts';

export { fetchMatcherClients };

const log = createModuleLogger('communication-repo');

export interface PaginationOptions {
  limit?: number;
  offset?: number;
}

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  limit: number;
  offset: number;
}

// In-memory pages: every row is read anyway. No limit given means all of them.
function paginate<T>(items: T[], options?: PaginationOptions): PaginatedResult<T> {
  const limit = options?.limit ?? items.length;
  const offset = options?.offset ?? 0;
  const total = items.length;
  const data = items.slice(offset, offset + limit);
  return { data, total, limit, offset };
}

// ============================================================================
// GROUPS
// ============================================================================

export async function getGroups(options?: PaginationOptions): Promise<PaginatedResult<Group>> {
  const allGroups = await kv.getByPrefix('communication:groups:');
  allGroups.sort(
    (a: Group, b: Group) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  return paginate(allGroups, options);
}

export async function getGroup(id: string): Promise<Group | null> {
  return await kv.get(`communication:groups:${id}`);
}

export async function saveGroup(group: Group): Promise<void> {
  await kv.set(`communication:groups:${group.id}`, group);
}

export async function deleteGroup(id: string): Promise<void> {
  await kv.del(`communication:groups:${id}`);
}

export async function getAllGroups(): Promise<Group[]> {
  const result = await getGroups();
  return result.data;
}

export async function getGroupById(groupId: string): Promise<Group | null> {
  return await getGroup(groupId);
}

// Group Members Cache
export async function getGroupMembersCache(groupId: string): Promise<CachedRecipient[] | null> {
  return await kv.get(`communication:group_members:${groupId}`);
}

export async function setGroupMembersCache(
  groupId: string,
  members: CachedRecipient[],
): Promise<void> {
  await kv.set(`communication:group_members:${groupId}`, members);
}

export async function deleteGroupMembersCache(groupId: string): Promise<void> {
  await kv.del(`communication:group_members:${groupId}`);
}

// ============================================================================
// GROUP CREATE / UPDATE (with auto-recalculation)
// ============================================================================

export async function createGroup(data: GroupCreate): Promise<Group> {
  const groupId = crypto.randomUUID();
  const externalContacts = data.externalContacts || [];
  const clientIds = data.clientIds || [];

  const group: Group = {
    id: groupId,
    name: data.name,
    description: data.description || '',
    color: data.color || undefined,
    type: data.type || 'custom',
    clientIds,
    externalContacts,
    filterConfig: filledRules(data.filterConfig),
    clientCount: clientIds.length + externalContacts.length,
    createdBy: data.createdBy || 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (hasRules(group.filterConfig)) group.manualClientIds = clientIds;
  const [saved] = await withCurrentMembers([group]);
  await saveGroup(saved);
  return saved;
}

export async function updateGroup(groupId: string, updates: Partial<Group>): Promise<Group> {
  const group = await getGroup(groupId);
  if (!group) {
    throw new Error('Group not found');
  }

  const clientIds = updates.clientIds !== undefined ? updates.clientIds : group.clientIds || [];
  const externalContacts =
    updates.externalContacts !== undefined
      ? updates.externalContacts
      : group.externalContacts || [];
  const filterConfig = filledRules(updates.filterConfig ?? group.filterConfig);

  const updatedData = {
    ...updates,
    type: updates.type || group.type || 'custom',
    clientIds,
    externalContacts,
    filterConfig,
    clientCount: clientIds.length + externalContacts.length,
    updatedAt: new Date().toISOString(),
  };

  Object.assign(group, updatedData);

  if (hasRules(filterConfig) && updates.clientIds) group.manualClientIds = updates.clientIds;

  const [saved] = updates.filterConfig === undefined ? [group] : await withCurrentMembers([group]);
  await saveGroup(saved);
  return saved;
}

// ============================================================================
// CAMPAIGNS
// ============================================================================

export async function getCampaigns(
  options?: PaginationOptions,
): Promise<PaginatedResult<Campaign>> {
  const allCampaigns = await kv.getByPrefix('communication:campaigns:');
  allCampaigns.sort(
    (a: Campaign, b: Campaign) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  return paginate(allCampaigns, options);
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  return await kv.get(`communication:campaigns:${id}`);
}

export async function saveCampaign(campaign: Campaign): Promise<void> {
  await kv.set(`communication:campaigns:${campaign.id}`, campaign);
}

export async function deleteCampaign(id: string): Promise<void> {
  await kv.del(`communication:campaigns:${id}`);
}

export async function getAllCampaigns(): Promise<Campaign[]> {
  const result = await getCampaigns();
  return result.data;
}

/**
 * A campaign row with ALL fields needed for sendCampaign, not saved yet.
 * The Campaign type requires: subject, bodyHtml, channel, recipientType,
 * selectedRecipients, selectedGroup, status, scheduling, etc.
 */
export function newCampaign(data: CampaignCreate & { createdBy?: string }): Campaign {
  return {
    id: data.id || crypto.randomUUID(),
    subject: data.subject,
    bodyHtml: data.bodyHtml,
    channel: data.channel || 'email',
    recipientType: data.recipientType,
    selectedRecipients: data.selectedRecipients || [],
    selectedGroup: data.selectedGroup as Campaign['selectedGroup'],
    selectedGroups: (data.selectedGroups || undefined) as Campaign['selectedGroups'],
    status: data.scheduling?.type === 'scheduled' ? 'scheduled' : 'draft',
    attachments: data.attachments || [],
    scheduling: data.scheduling || { type: 'immediate' },
    createdBy: data.createdBy || 'system',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function getCampaignById(campaignId: string): Promise<Campaign | null> {
  return await getCampaign(campaignId);
}

export async function updateCampaign(
  campaignId: string,
  updates: Partial<Campaign>,
): Promise<Campaign> {
  const campaign = await getCampaign(campaignId);
  if (!campaign) {
    throw new Error('Campaign not found');
  }
  Object.assign(campaign, updates, { updatedAt: new Date().toISOString() });
  await saveCampaign(campaign);
  return campaign;
}

// ============================================================================
// BULK GROUP RECALCULATION
// ============================================================================

/**
 * Recalculate membership for all dynamic groups based on current client data.
 * Accepts optional pre-fetched matcher clients for efficiency.
 */
export async function recalculateAllGroupMemberships(clients?: MatcherClient[]): Promise<void> {
  log.info('========== STARTING GROUP MEMBERSHIP RECALCULATION ==========');

  // The clients take seconds to read. The groups are read after them, so that a
  // group somebody saves in the meantime is not written back from an old copy.
  const clientList = clients || (await fetchMatcherClients());

  const allGroups = await getAllGroups();
  log.info('Fetched groups for recalculation', {
    groupCount: allGroups.length,
    groupNames: allGroups.map((g) => g.name),
  });

  log.info('Starting group matching', {
    groupCount: allGroups.length,
    clientCount: clientList.length,
  });

  const updatedGroups = recalculateGroupMembership(allGroups, clientList);

  // Only the groups with rules changed; the matcher returns the others as they are.
  for (const group of updatedGroups.filter((updated, i) => updated !== allGroups[i])) {
    log.info('Saving updated group', {
      groupId: group.id,
      groupName: group.name,
      memberCount: group.clientCount,
    });
    await saveGroup(group as unknown as Group);
  }

  log.success('========== GROUP MEMBERSHIP RECALCULATION COMPLETE ==========');
}
