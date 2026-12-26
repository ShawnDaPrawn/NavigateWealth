/**
 * To-Do cards given to an agent (`task_agent_work`). Every rule about
 * whose card it is and what state it must be in is in the database functions
 * (migrations `task_agent_work` and later), which lock the task they act on.
 */
import { createClient } from '../supabase-sdk.ts';
import type {
  AgentCard,
  AgentTask,
  AgentWorkload,
  BoardAgent,
  TaskAgentChange,
  TaskAgentView,
} from '../../../../shared/task-agents.ts';
import type { TaskFile } from '../task-files.ts';
import type { KvTask } from '../tasks-types.ts';
import type { StoredChecklistItem } from './task-checklist-repository.ts';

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

/** False when the question is not the open one any more, or the agent has moved on. */
export const answerAgent = (
  taskId: string,
  actor: string,
  name: string,
  { workId, askedAt, answer }: Extract<TaskAgentChange, { action: 'answer' }>,
) =>
  rpc<boolean>('answer_agent_task', {
    p_task: taskId,
    p_work: workId,
    p_asked: askedAt,
    p_answer: answer,
    p_actor: actor,
    p_name: name,
  });

/** Who has each card on the board, by task id. */
export async function boardAgents() {
  const rows = await rpc<(BoardAgent & { task: string; created: string })[]>(
    'board_task_agents',
    {},
  );
  return new Map(rows.map(({ task, ...row }) => [task, row]));
}

export const agentWorkload = () => rpc<AgentWorkload>('agent_workload', {});

export interface NewCardAnswer {
  made: boolean;
  /** What stopped it: the same email or card, its conversation, the day's limit, or a dry run. */
  why?: 'same' | 'conversation' | 'limit' | 'checked';
  cards?: { title: string; status: string; created: string }[];
}

/**
 * Check and save an agent's new card in one step, so calls sent together cannot
 * each see an empty board. The card goes first in To do.
 */
export const createAgentCard = (
  agentId: string,
  task: KvTask,
  steps: StoredChecklistItem[],
  { separate, limit, dryRun }: { separate: boolean; limit: number; dryRun: boolean },
) =>
  rpc<NewCardAnswer>('create_agent_card', {
    p_agent: agentId,
    p_task: task,
    p_steps: steps,
    p_separate: separate,
    p_limit: limit,
    p_dry_run: dryRun,
  });

/** How many cards this agent made in the last 24 hours, whichever tool it used. */
export const cardsMadeToday = async (agentId: string) =>
  (
    await rpc<{ today: number }>('check_new_card', {
      p_agent: agentId,
      p_message: null,
      p_thread: null,
    })
  ).today;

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

export const tickStep = (
  agentId: string,
  taskId: string,
  step: string,
  done: boolean,
  preview: boolean,
) =>
  rpc<{ result: 'ok'; done: number; total: number } | { result: 'no_step' | 'not_yours' } | null>(
    'tick_agent_step',
    {
      p_agent: agentId,
      p_task: taskId,
      p_step: step,
      p_done: done,
      p_preview: preview,
    },
  );

export const askHelp = (agentId: string, taskId: string, question: string, preview: boolean) =>
  rpc<boolean>('ask_agent_help', {
    p_agent: agentId,
    p_task: taskId,
    p_question: question,
    p_preview: preview,
  });

/** With no file, or as a preview, it checks and saves nothing. */
export const addAgentFile = (
  agentId: string,
  taskId: string,
  file: TaskFile | null,
  preview: boolean,
) =>
  rpc<'ok' | 'full' | null>('add_agent_file', {
    p_agent: agentId,
    p_task: taskId,
    p_file: file,
    p_preview: preview,
  });

/** A one-time address for one file, kept by its hash only. */
export const openUpload = (agentId: string, taskId: string, hash: string, name: string) =>
  rpc<'ok' | 'full' | null>('open_agent_upload', {
    p_agent: agentId,
    p_task: taskId,
    p_hash: hash,
    p_name: name,
  });

export const claimUpload = (hash: string) =>
  rpc<{ agent: string; agentName: string; task: string; name: string } | null>('use_agent_upload', {
    p_hash: hash,
  });

/** The client linked to the agent's own card and who gave it the card; null when it is not its card. */
export const cardClient = (agentId: string, taskId: string) =>
  rpc<{ clientId: string | null; givenBy: string } | null>('agent_task_client', {
    p_agent: agentId,
    p_task: taskId,
  });

/** Null when the card is not this agent's; without a path when it has no such file. */
export const cardFile = (agentId: string, taskId: string, fileId: string) =>
  rpc<Partial<Pick<TaskFile, 'name' | 'type' | 'size' | 'path'>> | null>('agent_task_file', {
    p_agent: agentId,
    p_task: taskId,
    p_file: fileId,
  });

// ── Vasco, which the server runs itself (`vasco-tasks.ts`). ─────────────────

/** The card, for one run only. Null unless it is waiting for Vasco. */
export const claimVascoTask = (taskId: string) =>
  rpc<(AgentCard & { openedAt: string }) | null>('claim_vasco_task', { p_task: taskId });

/** False, and nothing saved, once this run is not the one working on the card. */
export const finishVascoTask = (
  taskId: string,
  openedAt: string,
  /** Null asks `note` as a question instead of sending a draft for review. */
  draft: string | null,
  note: string,
  reviewer: string | null,
) =>
  rpc<boolean>('finish_vasco_task', {
    p_task: taskId,
    p_opened: openedAt,
    p_draft: draft,
    p_note: note,
    p_reviewer: reviewer,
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
