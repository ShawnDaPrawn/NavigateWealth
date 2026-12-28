/**
 * Who a client's adviser is: for access to their record, for notifications and for the
 * client's own home page.
 */

import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('fna-intake-adviser-resolver');

/** The adviser of a client whose profile is at hand: assigned to them, or named on their application. */
export async function adviserIdOnProfile(
  profile: Record<string, unknown> | null,
): Promise<string | null> {
  if (!profile) return null;
  if (typeof profile.adviserId === 'string' && profile.adviserId) return profile.adviserId;

  const applicationId = profile.applicationId ?? profile.application_id;
  if (!applicationId || typeof applicationId !== 'string') return null;

  const application = (await kv.get(`application:${applicationId}`)) as Record<
    string,
    unknown
  > | null;
  if (!application) return null;

  const adviserId = application.adviserId ?? application.reviewed_by ?? application.approvedBy;
  return typeof adviserId === 'string' && adviserId ? adviserId : null;
}

export async function resolveClientAdviserUserId(clientId: string): Promise<string | null> {
  try {
    const profile = await kv.get(`user_profile:${clientId}:personal_info`);
    return await adviserIdOnProfile(profile as Record<string, unknown> | null);
  } catch (error) {
    log.warn('Failed to resolve adviser for client', { clientId, error });
    return null;
  }
}
