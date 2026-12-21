import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import { normaliseTask } from '../task-normalisation.ts';
import type { KvTask } from '../tasks-types.ts';
import type {
  LibraryRecord,
  ManualEntry,
  ManualInput,
  ManualRecord,
  ManualSharing,
  TaskSkillView,
  TaskSkillChange,
} from '../../../../shared/operating-manual.ts';

type Agent = { agentId: string; serviceIds: string[] | null };
type ReadAs = 'staff' | 'editor' | 'vasco' | Agent;
const db = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

async function read(as: ReadAs, query: string, offset = 0, id?: string, serviceId?: string) {
  const { data, error } = await db().rpc('operating_manual_search', {
    p_audience: typeof as === 'string' ? as : 'agent',
    p_query: query.trim(),
    p_offset: offset,
    p_id: id ?? null,
    ...(typeof as === 'object' && {
      p_agent: as.agentId,
      p_services: as.serviceIds,
      p_service: serviceId ?? null,
    }),
  });
  if (error || !Array.isArray(data)) throw new Error('Could not read the operating manual');
  return data as ManualRecord[];
}

export async function readManual(canManage: boolean, query: string, offset: number, id?: string) {
  const rows = await read(canManage ? 'editor' : 'staff', query, offset, id);
  const items = rows
    .slice(0, 20)
    .map((row) => (canManage ? row : { ...row, agentIds: [], serviceId: null, vasco: false }));
  return { items, more: rows.length > 20, canManage };
}

/** The Agent Hub's skill list reads at most this many procedures, 20 at a time (§21.3). */
export const LIBRARY_LIMIT = 500;

/**
 * Every procedure's newest revision for the Agent Hub, editor view, with
 * drafts, narrowed by the same words the manual search matches. Past the
 * limit, words find a procedure the unfiltered list leaves out.
 */
export async function readLibrary(query = '') {
  const items: LibraryRecord[] = [];
  let more = true;
  for (let offset = 0; offset < LIBRARY_LIMIT; offset += 20) {
    const rows = await read('editor', query, offset);
    items.push(...rows.slice(0, 20));
    if (rows.length <= 20) {
      more = false;
      break;
    }
  }
  return { items: await withLiveSharing(items), more };
}

/**
 * Vasco and agents read a procedure's published version until a newer draft
 * is published (`operating_manual_search`), so the list's "who can use it"
 * comes from that version, not the draft.
 */
async function withLiveSharing(items: LibraryRecord[]) {
  const waiting = items.filter((r) => r.state === 'draft' && r.publishedVersion !== null);
  const live = new Map<string, ManualSharing>();
  for (let start = 0; start < waiting.length; start += 50) {
    const batch = waiting.slice(start, start + 50);
    const { data, error } = await db()
      .from('operating_manual_revisions')
      .select(
        'id, version, serviceId:skill->>serviceId, agentIds:skill->agentIds, vasco:skill->vasco',
      )
      .in(
        'id',
        batch.map((r) => r.id),
      )
      .eq('state', 'published');
    if (error || !Array.isArray(data)) throw new Error('Could not read the operating manual');
    const wanted = new Map(batch.map((r) => [r.id, r.publishedVersion]));
    for (const row of data as (ManualSharing & { id: string; version: number })[]) {
      if (wanted.get(row.id) !== row.version) continue;
      live.set(row.id, {
        serviceId: row.serviceId ?? null,
        agentIds: Array.isArray(row.agentIds) ? row.agentIds : [],
        vasco: row.vasco === true,
      });
    }
  }
  return items.map((r) => (live.has(r.id) ? { ...r, live: live.get(r.id) } : r));
}

const entry = ({
  id,
  version,
  title,
  category,
  whenToUse,
  requirements,
  steps,
  stopWhen,
  completion,
}: ManualRecord): ManualEntry => ({
  id,
  version,
  title,
  category,
  whenToUse,
  requirements,
  steps,
  stopWhen,
  completion,
});

/** One projection for staff Vasco and the vault. No agent assignments, vault data or authors. */
export async function searchManual(
  query: string,
  as: 'vasco' | Agent,
  serviceId?: string,
): Promise<ManualEntry[]> {
  return (await read(as, query, 0, undefined, serviceId)).map(entry);
}

/**
 * One procedure as an assistant may read it: its published version, only if
 * that version is shared with the assistant and, for an agent, in its reach.
 */
export async function readManualEntry(id: string, as: 'vasco' | Agent) {
  const [row] = await read(as, '', 0, id);
  return row ? entry(row) : null;
}

export async function appendRevision(
  id: string,
  version: number,
  state: ManualRecord['state'],
  skill: ManualInput,
  actor: string,
) {
  const { data, error } = await db()
    .from('operating_manual_revisions')
    .insert({ id, version, state, skill, author_id: actor })
    .select('created_at')
    .single();
  if (error?.code === '23505') return null;
  if (error || !data) throw new Error('Could not save the operating manual');
  return data.created_at as string;
}

export async function startTaskWork(
  taskId: string,
  createdAt: string,
  updatedAt: string,
  actor: string,
): Promise<KvTask | null> {
  const { data, error } = await db().rpc('start_task_work_as', {
    p_actor: actor,
    p_task: taskId,
    p_created: createdAt,
    p_updated: updatedAt,
  });
  if (error) throw new Error('Could not start work on this task');
  return data ? normaliseTask(data) : null;
}

export async function getTaskSkill(
  taskId: string,
  canManage: boolean,
): Promise<TaskSkillView | null> {
  const { data, error } = await db().rpc('get_task_skill', { p_task: taskId });
  if (error) throw new Error('Could not load the task procedure');
  return data ? { ...data, canManage } : null;
}

export async function setTaskSkill(taskId: string, change: TaskSkillChange, actor: string) {
  const { data, error } = await db().rpc('set_task_skill', {
    p_task: taskId,
    p_created: change.createdAt,
    p_skill: change.skillId,
    p_version: change.version,
    p_expected: change.expectedId,
    p_checklist: change.createChecklist,
    p_actor: actor,
  });
  if (error || !data) throw new Error('Could not save the task procedure');
  return data as string;
}
