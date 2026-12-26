/** What comes in from the website, the client portal and Ask Vasco: `submission:<id>`. */
import { createKvRepository } from './kv-repository.ts';

export type SubmissionType =
  | 'quote'
  | 'will_draft'
  | 'tax_planning'
  | 'consultation'
  | 'contact'
  | 'client_signup'
  | 'change_request'
  /** "Email me my report" on a public calculator (the `calculators` function). */
  | 'calculator';
export type SubmissionStatus = 'new' | 'pending' | 'completed' | 'archived';

export interface Submission {
  id: string;
  type: SubmissionType;
  /**
   * What staff set by hand. Once the submission has a task, the task decides
   * instead: read it through `submission-tasks.ts`.
   */
  status: SubmissionStatus;
  /** Where the submission originated. The public route accepts only the first two. */
  sourceChannel: 'website_form' | 'admin' | 'client_portal' | 'ask_vasco';
  /**
   * Free-form payload from the source component.
   * Fields are intentionally not typed here — each source form
   * defines its own schema and writes into this map.
   */
  payload: Record<string, unknown>;
  /** Convenience display fields populated by the source form */
  submitterName?: string;
  submitterEmail?: string;
  submittedAt: string;
  /** Internal notes added by admin staff */
  notes?: string;
  assignedTo?: string;
  /** The task that handles it, once one is made. */
  taskId?: string;
  /**
   * The client staff said it is from; null when they said it is nobody on the
   * client list. Unset until then. Read it through `submission-client.ts`.
   */
  clientId?: string | null;
  /** When staff marked it handled by hand. A task keeps its own. */
  completedAt?: string;
  updatedAt: string;
  updatedBy?: string;
}

export const submissionRows = createKvRepository<Submission>('submission:');

/**
 * The client who sent it while signed in. The server writes both channels, and
 * the ID, from the session: the public form can send neither.
 */
export function signedInClientId({
  sourceChannel,
  payload,
}: Pick<Submission, 'sourceChannel' | 'payload'>): string | null {
  if (sourceChannel !== 'client_portal' && sourceChannel !== 'ask_vasco') return null;
  const id = payload.clientId ?? payload.userId;
  return typeof id === 'string' && id ? id : null;
}
