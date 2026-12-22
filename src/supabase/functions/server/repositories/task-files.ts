/**
 * The list of files on a card (`task_attachments:<task id>`). Both writes are
 * one step in the database, so two people, or a person and an agent, who change
 * it at the same moment never undo each other.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import type { TaskFile } from '../task-files.ts';
import { createKvRepository } from './kv-repository.ts';

/** Files added before December 2026 also keep a long-lived `url`. */
export type StoredTaskFile = TaskFile & { url?: string };

const rows = createKvRepository<StoredTaskFile[]>('task_attachments:');

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error('Could not reach the card’s files');
  return data as T;
}

export const taskFiles = {
  async list(taskId: string): Promise<StoredTaskFile[]> {
    const list = await rows.get(taskId);
    return Array.isArray(list) ? list : [];
  },
  add: (taskId: string, file: TaskFile) =>
    rpc<void>('add_task_file', { p_task: taskId, p_file: file }),
  /** The file it took off the list, or null when it was not there. */
  remove: (taskId: string, fileId: string) =>
    rpc<StoredTaskFile | null>('remove_task_file', { p_task: taskId, p_file: fileId }),
};
