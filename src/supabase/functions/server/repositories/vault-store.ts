/**
 * Storage for everything around the logins: services, skills, suggested
 * skills, AI agent connections, approvals, activity and unlock state. Secrets never live here —
 * only hashes of tokens and references to vault entries.
 */
import type {
  Service,
  Skill,
  ProcedureSuggestion,
  SkillSuggestion,
  VaultApproval,
  VaultConnection,
  VaultEvent,
} from '../../../../shared/password-manager.ts';
import { createKvRepository } from './kv-repository.ts';
import { db } from './password-vault.ts';
import { createModuleLogger } from '../stderr-logger.ts';

const log = createModuleLogger('vault-store');

const TABLE = 'kv_store_91ed8379';

export interface StoredConnection extends VaultConnection {
  /** Changes with every save, so two saves at once cannot undo each other. */
  revision?: string;
  secretHash: string;
  tokenHash: string;
  tokenExpires: number;
  /** The refresh token from its last sign-in. It lasts until `expiresAt`. */
  refreshHash?: string;
  /** Tokens a renewal has just replaced, good for a few minutes more. */
  replacedTokens?: { hash: string; expires: number }[];
}
export interface StoredApproval extends VaultApproval {
  revision: string;
}
export interface UnlockRecord {
  lastActive: number;
}
export interface VaultSettings {
  aiPaused: boolean;
}

export const connections = createKvRepository<StoredConnection>('pvault-connection:');
export const services = createKvRepository<Service>('pvault-service:');
export const skills = createKvRepository<Skill>('pvault-skill:');
/** Drafts awaiting review (GUIDELINES §21.1), removed when published or discarded. */
export const suggestions = createKvRepository<SkillSuggestion>('pvault-suggestion:');
/** Procedures agents suggested, waiting the same way (vault-procedure-suggestions.ts). */
export const procedureSuggestions = createKvRepository<ProcedureSuggestion>(
  'pvault-procedure-suggestion:',
);
export const approvals = createKvRepository<StoredApproval>('pvault-approval:');
export const events = createKvRepository<VaultEvent>('pvault-event:');
export const unlocks = createKvRepository<UnlockRecord>('pvault-unlock:');
export const settings = createKvRepository<VaultSettings>('pvault-settings:');

/**
 * Compare-and-set on any KV row whose value carries `field`. Returns false when
 * another writer got there first, so callers re-read instead of overwriting.
 */
export async function compareAndSet(
  key: string,
  value: unknown,
  field: string,
  expected: string,
): Promise<boolean> {
  const { data, error } = await db()
    .from(TABLE)
    .update({ value })
    .eq('key', key)
    .eq('value->>' + field, expected)
    .select('key');
  if (error) throw new Error('Password vault update failed');
  return Boolean(data?.length);
}

/**
 * Notes on the connection that the agent called, and whether it asked for its
 * tasks. The database changes only those times, so a switch a super admin
 * saves meanwhile stands. A call is never refused because this failed.
 */
export async function touchAgent(id: string, tasks: boolean) {
  try {
    const { error } = await db().rpc('touch_agent', { p_agent: id, p_tasks: tasks });
    if (error) throw new Error('Not saved');
  } catch {
    log.warn('Could not note an agent’s call', { agent: id, tasks });
  }
}

export async function isAiPaused() {
  return (await settings.get('global'))?.aiPaused ?? false;
}
