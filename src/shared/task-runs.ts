import type { ManualEntry } from './operating-manual.ts';

/** One draft Vasco is asked for on a card. */
export interface TaskRun {
  id: string;
  linkId: string;
  revision: number;
  state: 'queued' | 'working' | 'blocked' | 'review' | 'completed' | 'cancelled';
  agentId: string | null;
  agentName: string;
  brief: string;
  autoComplete: boolean;
  valid: boolean;
  events: { at: string; actor: string; action: string; note: string }[];
}

export interface TaskRunView {
  run: TaskRun | null;
  vasco: boolean;
}

export type TaskRunChange =
  | {
      action: 'start';
      linkId: string;
      updatedAt: string;
      brief: string;
      autoComplete: boolean;
    }
  | { action: 'cancel' | 'approve'; runId: string; revision: number };

export interface AssignedTask {
  runId: string;
  revision: number;
  state: 'queued' | 'working';
  brief: string;
  skill: ManualEntry;
}

export interface AgentUpdate {
  runId: string;
  revision: number;
  action: 'claim' | 'progress' | 'block' | 'submit';
  note: string;
}
