/**
 * Saving submissions: what a website form, the client portal or Ask Vasco sent
 * in. The `payload` is open, because each form has its own fields.
 *
 * Staff screens and the portal read them through `submission-tasks.ts`, where a
 * submission that has a task takes its status from the task.
 */
import {
  submissionRows,
  type Submission,
  type SubmissionStatus,
  type SubmissionType,
} from './repositories/submissions-repository.ts';

export type { Submission, SubmissionStatus, SubmissionType };

export interface CreateSubmissionInput {
  type: SubmissionType;
  sourceChannel: Submission['sourceChannel'];
  payload: Record<string, unknown>;
  submitterName?: string;
  submitterEmail?: string;
  /** The task that was made with it, for a request that makes its own. */
  taskId?: string;
}

export interface UpdateSubmissionInput {
  status?: SubmissionStatus;
  notes?: string;
  assignedTo?: string;
  payload?: Record<string, unknown>;
  taskId?: string;
  clientId?: string | null;
}

const generateId = () => `sub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/** Two people saving at once is ordinary; more than this many in a row is not. */
const SAVE_ATTEMPTS = 5;

export const submissionsService = {
  /** One submission as it was saved. */
  getById(id: string): Promise<Submission | null> {
    return submissionRows.get(id);
  },

  /** A new submission always starts as 'new'. */
  async create(input: CreateSubmissionInput, createdBy?: string): Promise<Submission> {
    const now = new Date().toISOString();
    const submission: Submission = {
      id: generateId(),
      type: input.type,
      status: 'new',
      sourceChannel: input.sourceChannel,
      payload: input.payload,
      submitterName: input.submitterName,
      submitterEmail: input.submitterEmail,
      ...(input.taskId && { taskId: input.taskId }),
      submittedAt: now,
      updatedAt: now,
      updatedBy: createdBy,
    };
    await submissionRows.put(submission.id, submission);
    return submission;
  },

  /**
   * Change some fields and keep the rest. Written only over the version that was
   * read, so a note saved while its task is being made loses neither.
   */
  async update(id: string, input: UpdateSubmissionInput, updatedBy?: string): Promise<Submission> {
    const { payload, ...fields } = input;
    const changed = Object.entries(fields).filter(([, value]) => value !== undefined);
    const updated = await this.change(id, updatedBy, (existing) => ({
      ...Object.fromEntries(changed),
      ...(payload && { payload: { ...existing.payload, ...payload } }),
    }));
    return updated!;
  },

  /**
   * Change a submission as it is at that moment: `change` is asked again when
   * someone else saves first. Null when it declines.
   */
  async change(
    id: string,
    updatedBy: string | undefined,
    change: (
      existing: Submission,
    ) => Partial<Submission> | null | Promise<Partial<Submission> | null>,
  ): Promise<Submission | null> {
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
      const existing = await submissionRows.get(id);
      if (!existing) throw new Error(`Submission not found: ${id}`);
      const changed = await change(existing);
      if (!changed) return null;
      const now = new Date(
        Math.max(Date.now(), (Date.parse(existing.updatedAt) || 0) + 1),
      ).toISOString();
      const { status = existing.status } = changed;
      const updated: Submission = {
        ...existing,
        ...changed,
        // A note saved later is not a second completion.
        ...(status !== existing.status && {
          completedAt: status === 'completed' ? now : undefined,
        }),
        updatedAt: now,
        updatedBy,
      };
      if (await submissionRows.putIf(id, updated, 'updatedAt', existing.updatedAt)) return updated;
    }
    throw new Error(`Submission is being changed by someone else: ${id}`);
  },

  /** Removed for good. Any task made from it stays on the board. */
  delete(id: string): Promise<void> {
    return submissionRows.remove(id);
  },
};
