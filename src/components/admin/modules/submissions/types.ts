/**
 * Submissions Manager — Types
 *
 * All types for the Submissions Manager module. The `payload` field is
 * intentionally open to accommodate any source form's field set without
 * requiring changes here when new form components are wired up.
 *
 * §9.1 — Strict typing except where flexibility is explicit design intent.
 * §5.2 — Public types only; internal UI types kept local to components.
 */
import type { ClientOption, Task, TaskStatus } from '../tasks/shell';

// ── Enumerations ──────────────────────────────────────────────────────────────

export type SubmissionType =
  | 'quote'
  | 'will_draft'
  | 'tax_planning'
  | 'consultation'
  | 'contact'
  | 'client_signup'
  | 'change_request'
  | 'calculator';
export type SubmissionStatus = 'new' | 'pending' | 'completed' | 'archived';
export type SubmissionSourceChannel = 'website_form' | 'admin' | 'client_portal' | 'ask_vasco';

// ── Core Entities ─────────────────────────────────────────────────────────────

/**
 * A single incoming submission.
 *
 * `payload` is a flexible key-value store populated by the source form.
 * Fields within payload are not typed here — each form component defines
 * its own schema and posts it into payload. The Submissions Manager renders
 * payload fields dynamically so no changes are needed here when new forms
 * are wired up.
 */
export interface Submission {
  id: string;
  type: SubmissionType;
  /** Once it has a task, the server reads this from the task. */
  status: SubmissionStatus;
  /** The task that handles it, once one is made. */
  task?: SubmissionTask;
  sourceChannel: SubmissionSourceChannel;
  /**
   * Free-form data from the source form.
   * Rendered dynamically in the detail drawer — no hardcoded field access.
   */
  payload: Record<string, unknown>;
  submitterName?: string;
  submitterEmail?: string;
  submittedAt: string;
  notes?: string;
  assignedTo?: string;
  /** When it was marked handled by hand. Its task keeps its own. */
  completedAt?: string;
  updatedAt: string;
  updatedBy?: string;
}

/** The task that handles a submission. The list names its people; a single read gives their IDs. */
export interface SubmissionTask {
  id: string;
  status: TaskStatus;
  madeAt?: string;
  /** Missing when the task made itself. */
  madeBy?: string;
  maker?: string;
  ownerId?: string;
  owner?: string;
  reviewer?: string;
  completedAt?: string;
  agent?: Task['agent'];
}

// ── API Input/Output Types ────────────────────────────────────────────────────

export interface CreateSubmissionInput {
  type: SubmissionType;
  sourceChannel: SubmissionSourceChannel;
  payload: Record<string, unknown>;
  submitterName?: string;
  submitterEmail?: string;
}

export interface UpdateSubmissionInput {
  status?: SubmissionStatus;
  notes?: string;
  assignedTo?: string;
  /** Merges into existing payload — does not replace it */
  payload?: Record<string, unknown>;
}

export interface SubmissionsFilters {
  type?: SubmissionType;
  status?: SubmissionStatus;
  search?: string;
}

// ── The client it is from ─────────────────────────────────────────────────────

/** What the sender and a client's record have in common. */
export type SharedDetail = 'email' | 'phone' | 'name';

export interface SubmissionClient {
  client: ClientOption | null;
  /** Someone is linked, but you may not open their record. */
  unavailable: boolean;
  /** Who says so: they were signed in, its task, a member of staff, or a match. */
  from: 'session' | 'task' | 'staff' | 'match';
  shared: SharedDetail[];
  /** Who it may be, when a match is not certain. */
  possible: { client: ClientOption; shared: SharedDetail[] }[];
}

/** The same, in the few words a row of the inbox shows. */
export interface InboxClient {
  client: ClientOption | null;
  unavailable: boolean;
  /** How many clients it may be, when that is not certain. */
  possible: number;
}
export type InboxClients = Record<string, InboxClient>;
