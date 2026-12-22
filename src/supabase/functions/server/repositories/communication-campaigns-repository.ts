/**
 * Campaign records (`communication:campaigns:{id}`): the conditional writes a
 * scheduled send needs, so a message is claimed, cancelled or repeated once.
 */
import * as kv from '../kv_store.tsx';
import { createKvRepository } from './kv-repository.ts';
import type { Campaign, CampaignStatus } from '../communication-types.ts';

const NAMESPACE = 'communication:campaigns:';

const campaigns = createKvRepository<Campaign>(NAMESPACE);

/** Rows in one status, filtered in the database. */
export async function listCampaignsByStatus(status: CampaignStatus): Promise<Campaign[]> {
  return (await kv.getByPrefixWhereFieldEquals(NAMESPACE, 'status', status)) as Campaign[];
}

/** Save `campaign` only while its stored status is still `from`. */
export async function moveCampaignFrom(from: CampaignStatus, campaign: Campaign): Promise<boolean> {
  return await campaigns.putIf(campaign.id, campaign, 'status', from);
}

/** Create a campaign unless that id exists already. */
export async function createCampaignOnce(campaign: Campaign): Promise<boolean> {
  return await campaigns.putIfAbsent(campaign.id, campaign);
}
