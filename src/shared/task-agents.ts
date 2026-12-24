/** A To-Do card given to an agent: one connected under Agent Hub → Agents, or Vasco. */

import type { ConnectionTool } from './password-manager.ts';

/**
 * Vasco works inside Navigate Wealth and is no connection, so its id is fixed:
 * the same one as `vasco_agent()` in the database.
 */
export const VASCO_AGENT_ID = '7a5c0000-0000-4000-8000-000000000001';

/** A draft takes less than a minute. After this a run has stopped, and another may start. */
export const VASCO_RUN_MS = 5 * 60_000;

/** Agent handoffs go to an eligible saved reviewer, otherwise to the person giving the card. */
export function agentReviewer<T extends { id: string; canReview?: boolean }>(
  people: readonly T[],
  saved: unknown,
  givenBy: string,
): T | null {
  const eligible = (id: unknown) =>
    people.find((person) => person.id === id && person.canReview !== false);
  return eligible(saved) ?? eligible(givenBy) ?? null;
}

export interface TaskAgentWork {
  id: string;
  agentId: string;
  agentName: string;
  instructions: string;
  givenBy: string;
  givenAt: string;
  /** Null until the agent reads the card, and again after it is sent back. */
  openedAt: string | null;
  sentBackAt: string | null;
  /** What the agent needs from a person before it can go on. */
  question: string | null;
  askedAt: string | null;
  answeredAt: string | null;
  /** Moves with everything the agent does, ticking a step included. */
  changedAt: string;
  state: 'given' | 'review' | 'done';
  /** False once the agent's connection is paused, revoked or expired. */
  connected: boolean;
}

/** An agent a card can be given to, and how it runs (`VaultConnection`). */
export interface TaskAgentChoice {
  id: string;
  name: string;
  open: number;
  tool: ConnectionTool | null;
  runs: string | null;
  checkedAt: string | null;
}

/**
 * Each agent's cards by its id, for Agent Hub → Agents. `open` counts those it
 * has now, as in the list on a card; an agent that never had one is not here.
 */
export type AgentWorkload = Record<string, { open: number; startedAt: string | null }>;

export interface TaskAgentView {
  agents: TaskAgentChoice[];
  work: TaskAgentWork | null;
}

export type TaskAgentChange =
  | { action: 'give'; createdAt: string; agentId: string; instructions: string }
  | { action: 'answer'; workId: string; askedAt: string; answer: string }
  | { action: 'stop'; workId: string };

/** Who has a card, as the board shows it. `since` is when that began. */
export interface BoardAgent {
  name: string;
  state: 'given' | 'working' | 'help' | 'review' | 'done';
  since: string;
}

/** One card in an agent's `my_tasks`. */
export interface AgentTask {
  id: string;
  title: string;
  priority: string;
  due?: string;
  given_at: string;
  opened: boolean;
  /** It asked a person for help and has no answer yet. */
  asked: boolean;
  answered_at?: string;
  sent_back_at?: string;
}

/** The whole card, as the database gives it to the agent holding it. */
export interface AgentCard {
  task: {
    id: string;
    title: string;
    description: string | null;
    priority: string;
    due: string | null;
    category: string | null;
    tags: string[];
  };
  instructions: string;
  givenBy: string;
  givenAt: string;
  sentBackAt: string | null;
  /** Its own open question, still without an answer. */
  question: string | null;
  answeredAt: string | null;
  checklist: { id: string; text: string; done: boolean; done_by?: string; done_at?: string }[];
  notes: { at: string; by: string | null; text: string }[];
  files: {
    id?: string;
    name: string;
    type?: string;
    size?: number;
    added_by?: string;
    added_at?: string;
  }[];
  skill: { id: string; version: number } | null;
}
