/** A To-Do card given to a connected agent (Agent Hub → Agents). */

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
  state: 'given' | 'review' | 'done';
  /** False once the agent's connection is paused, revoked or expired. */
  connected: boolean;
}

export interface TaskAgentView {
  agents: { id: string; name: string; open: number }[];
  work: TaskAgentWork | null;
}

export type TaskAgentChange =
  | { action: 'give'; createdAt: string; agentId: string; instructions: string }
  | { action: 'stop'; workId: string };

/** One card in an agent's `my_tasks`. */
export interface AgentTask {
  id: string;
  title: string;
  priority: string;
  due?: string;
  given_at: string;
  opened: boolean;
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
  checklist: { id: string; text: string; done: boolean }[];
  notes: { at: string; by: string | null; text: string }[];
  files: { name: string; type: string | null; size: number | null }[];
  skill: { id: string; version: number } | null;
}
