/**
 * The conversations in which the modules of a Record of Advice are written
 * =========================================================================
 *
 * One record per draft and module (`roa:conversation:<draft>:<module>`), apart
 * from the draft itself. So whatever copies or deletes a draft has to do the
 * same with these.
 */
import type { RoAModuleConversationRecord } from '../advice-engine/advice-engine-roa-draft-types.ts';
import { createKvRepository } from './kv-repository.ts';

const conversations = createKvRepository<RoAModuleConversationRecord>('roa:conversation:');
const idOf = (draftId: string, moduleId: string) => `${draftId}:${moduleId}`;

async function conversationsOf(draftId: string): Promise<RoAModuleConversationRecord[]> {
  const rows = await conversations.listWithKeys('one Record of Advice', `${draftId}:`);
  return rows.map(({ value }) => value);
}

export function readConversation(
  draftId: string,
  moduleId: string,
): Promise<RoAModuleConversationRecord | null> {
  return conversations.get(idOf(draftId, moduleId));
}

export async function storeConversation(record: RoAModuleConversationRecord): Promise<void> {
  await conversations.put(idOf(record.draftId, record.moduleId), record);
}

/** For a new version of a draft: its adviser goes on from what was already said. */
export async function copyConversations(fromDraftId: string, toDraftId: string): Promise<void> {
  const records = await conversationsOf(fromDraftId);
  await conversations.putMany(
    records.map((record) => [idOf(toDraftId, record.moduleId), { ...record, draftId: toDraftId }]),
  );
}

export async function removeConversations(draftId: string): Promise<void> {
  const records = await conversationsOf(draftId);
  await conversations.removeMany(records.map(({ moduleId }) => idOf(draftId, moduleId)));
}
