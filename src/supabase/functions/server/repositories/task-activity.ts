import { createClient } from '../supabase-sdk.ts';
import { resolveClientFirstName, resolveClientLastName } from '../client-display-name.ts';
import { createModuleLogger } from '../stderr-logger.ts';
import { clientProfileId, clientProfiles } from './client-adviser-repository.ts';

const log = createModuleLogger('task-activity');

interface Activity {
  id: string;
  taskId: string;
  text: string;
  kind: string;
  authorId?: string;
  authorName?: string;
  createdAt: string;
}

interface LinkRow {
  seq: number;
  task_id: string;
  task_created: string;
  client_id: string | null;
}

function database() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
}

async function rpc<T>(name: string, args: Record<string, unknown>) {
  const { data, error } = await database().rpc(name, args);
  if (error) throw new Error('Could not access task history');
  return data as T;
}

export async function listActivity(taskId: string, created: string) {
  const entries: Activity[] = [];
  // Keyset pagination keeps a concurrent insert from shifting page boundaries.
  for (;;) {
    const page: Activity[] = await rpc<Activity[]>('task_history_page', {
      p_task: taskId,
      p_created: created,
      p_before: entries.at(-1)?.id ?? null,
    });
    entries.push(...page);
    if (page.length < 100) return entries;
  }
}

export function postUpdate(
  taskId: string,
  created: string,
  actor: string,
  author: string,
  text: string,
) {
  return rpc<Activity | null>('post_task_update', {
    p_task: taskId,
    p_created: created,
    p_actor: actor,
    p_author: author,
    p_text: text,
  });
}

export async function updateTimes(ids: string[]) {
  const result = new Map<string, { created: string; at: string }>();
  for (let i = 0; i < ids.length; i += 500) {
    const times = await rpc<Array<{ id: string; created: string; at: string }>>(
      'task_update_times',
      { p_tasks: ids.slice(i, i + 500) },
    );
    for (const row of times) result.set(row.id, row);
  }
  return result;
}

export function currentLink(taskId: string) {
  return rpc<{ clientId: string | null; revision: string } | null>('current_task_client', {
    p_task: taskId,
  });
}

const LINKS_AT_ONCE = 500;

/** `currentLink` for a list of tasks: the client each is linked to now, by task ID. */
export async function currentLinks(tasks: { id?: string; created_at?: unknown }[]) {
  const links = new Map<string, string | null>();
  const made = new Map(tasks.flatMap(({ id, created_at }) => (id ? [[id, created_at]] : [])));
  const ids = [...made.keys()];
  // Every ID goes into the address of the read.
  for (let i = 0; i < ids.length; i += 100) {
    let before: number | undefined;
    // One answer holds only so many rows, and one busy task could fill it.
    for (;;) {
      let query = database()
        .from('task_activity')
        .select('seq, task_id, task_created, client_id')
        .eq('kind', 'client')
        .in('task_id', ids.slice(i, i + 100));
      if (before !== undefined) query = query.lt('seq', before);
      const { data, error } = await query.order('seq', { ascending: false }).limit(LINKS_AT_ONCE);
      if (error) throw new Error('Could not access task history');
      const page = data as LinkRow[];
      // Newest first. A task made again under the same ID starts with no client.
      for (const row of page)
        if (!links.has(row.task_id) && made.get(row.task_id) === row.task_created)
          links.set(row.task_id, row.client_id);
      if (page.length < LINKS_AT_ONCE) break;
      before = page.at(-1)!.seq;
    }
  }
  return links;
}

export function setClient(
  taskId: string,
  created: string,
  actor: string,
  clientId: string | null,
  expectedRevision: string | null,
) {
  return rpc<boolean>('set_task_client', {
    p_task: taskId,
    p_created: created,
    p_actor: actor,
    p_client: clientId,
    p_expected: expectedRevision,
  });
}

/**
 * Link a task that was just created to its client. A task made from a client's
 * note or request is still raised if the link fails: it is logged, not thrown.
 */
export async function linkNewTask(
  taskId: string,
  created: string,
  actor: string,
  clientId: string,
) {
  try {
    if (await setClient(taskId, created, actor, clientId, null)) return true;
    log.warn('A new task could not be linked to its client', { taskId });
  } catch (error) {
    log.warn('A new task could not be linked to its client', {
      taskId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return false;
}

/**
 * The client each open task on the board is linked to, newest link first.
 * Identifiers only, at most 501 rows: the caller names the first 500.
 */
export function boardClientLinks() {
  return rpc<Array<{ id: string; clientId: string }>>('board_task_clients', {});
}

export function linkedTasks(clientId: string) {
  return rpc<Array<{ id: string; title: string; status: string }>>('client_linked_tasks', {
    p_client: clientId,
  });
}

// This prefilter is not an access decision. Only the client service can resolve
// the current status and security flags. Never put a name in a PostgREST URL.
export async function* clientCandidatePages() {
  const db = database();
  const perPage = 100;
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error('Client directory unavailable');
    const users = data.users;
    const profiles = await clientProfiles.getMany(users.map((user) => clientProfileId(user.id)));
    yield users.map(({ id, user_metadata }, i) => ({
      id,
      firstName: resolveClientFirstName(profiles[i], user_metadata),
      lastName: resolveClientLastName(profiles[i], user_metadata),
      clientNumber: profiles[i]?.clientNumber,
    }));
    if (users.length < perPage) return;
  }
}
