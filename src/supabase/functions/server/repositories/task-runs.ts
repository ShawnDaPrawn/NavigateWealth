/**
 * Vasco's drafts for a To-Do card. A card given to an outside agent is in
 * `task-agents.ts`; these functions could once serve both, so `p_agent` is null.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import type {
  AgentUpdate,
  AssignedTask,
  TaskRunChange,
  TaskRunView,
} from '../../../../shared/task-runs.ts';

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error('Could not access delegated work');
  return data as T;
}

export function taskRuns(taskId: string, manage: boolean) {
  return rpc<TaskRunView>('task_agent_view', { p_task: taskId, p_manage: manage });
}

export function startRun(
  taskId: string,
  actor: string,
  change: Extract<TaskRunChange, { action: 'start' }>,
) {
  return rpc<string | null>('start_task_agent', {
    p_task: taskId,
    p_link: change.linkId,
    p_stamp: change.updatedAt,
    p_actor: actor,
    p_agent: null,
    p_brief: change.brief,
    p_auto: change.autoComplete,
  });
}

function advance(
  identity: { p_staff: string | null; p_task: string | null },
  event: Omit<AgentUpdate, 'action'> & { action: AgentUpdate['action'] | 'cancel' | 'approve' },
) {
  return rpc<number | null>('advance_task_agent', {
    ...identity,
    p_agent: null,
    p_run: event.runId,
    p_revision: event.revision,
    p_action: event.action,
    p_note: event.note,
    p_preview: false,
  });
}
export function reviewRun(
  taskId: string,
  actor: string,
  change: Exclude<TaskRunChange, { action: 'start' }>,
) {
  return advance(
    { p_staff: actor, p_task: taskId },
    {
      ...change,
      note:
        change.action === 'cancel'
          ? 'Delegation cancelled.'
          : 'Result approved and task completed.',
    },
  );
}

export function internalWork(runId: string) {
  return rpc<AssignedTask[]>('assigned_task_work', { p_agent: null, p_run: runId });
}
export function reportInternal(event: AgentUpdate) {
  return advance({ p_staff: null, p_task: null }, event);
}
