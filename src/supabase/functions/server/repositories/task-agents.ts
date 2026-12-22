/**
 * To-Do cards given to connected agents (`task_agent_work`). Every rule about
 * whose card it is and what state it must be in is in the database functions
 * (migration `task_agent_work`), which lock the task they act on.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import type {
  AgentCard,
  AgentTask,
  TaskAgentChange,
  TaskAgentView,
} from '../../../../shared/task-agents.ts';

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error('Could not reach the agent’s cards');
  return data as T;
}

// ── People ──────────────────────────────────────────────────────────────────

export const taskAgentView = (taskId: string) =>
  rpc<TaskAgentView | null>('task_agent_card', { p_task: taskId });

export const giveToAgent = (
  taskId: string,
  actor: string,
  change: Extract<TaskAgentChange, { action: 'give' }>,
) =>
  rpc<'ok' | 'changed' | 'agent' | 'busy'>('give_task_to_agent', {
    p_task: taskId,
    p_created: change.createdAt,
    p_agent: change.agentId,
    p_instructions: change.instructions,
    p_actor: actor,
  });

export const takeBack = (taskId: string, workId: string, actor: string) =>
  rpc<boolean>('stop_agent_task', { p_task: taskId, p_work: workId, p_actor: actor });

// ── The agent. `agentId` is always the connection the MCP authenticated. ────

export const agentTasks = (agentId: string) =>
  rpc<AgentTask[]>('agent_tasks', { p_agent: agentId });

export const openCard = (agentId: string, taskId: string) =>
  rpc<AgentCard | null>('open_agent_task', { p_agent: agentId, p_task: taskId });

export const addAgentNote = (agentId: string, taskId: string, text: string, preview: boolean) =>
  rpc<boolean>('add_agent_note', {
    p_agent: agentId,
    p_task: taskId,
    p_text: text,
    p_preview: preview,
  });

export const sendCard = (
  agentId: string,
  taskId: string,
  summary: string,
  reviewer: string | null,
  preview: boolean,
) =>
  rpc<{ sent: boolean; unticked: number } | null>('send_agent_task', {
    p_agent: agentId,
    p_task: taskId,
    p_summary: summary,
    p_reviewer: reviewer,
    p_preview: preview,
  });
