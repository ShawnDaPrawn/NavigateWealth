/**
 * The drafting of one stored will, from start to the row that says how it
 * ended.
 *
 * It runs after the request that asked for it has been answered
 * (`drafts-route.ts`), so nothing here can reach the caller: every ending is
 * written to the will's row, and whoever polls for the will reads it there.
 * That includes the endings that are faults. A draft that throws is stored as
 * `failed` with a code, logged, and reported (`report`), because no response
 * exists to carry the error to the issues dashboard.
 *
 * Never rejects.
 */
import type { WillAnswers } from '../../../shared/wills/index.ts';
import type { AskFor } from './claude.ts';
import { claudeFailureCode } from './claude-failure.ts';
import { draftWill } from './draftWill.ts';
import type { DraftResult, WillStore } from './store.ts';

/**
 * How long one draft may take. The platform stops a worker 400 seconds after
 * it started (the project's plan; 150 on the free plan), and a draft can be
 * four model requests: drafted, reviewed, redrafted, reviewed again.
 */
export const DRAFT_TIME_LIMIT_MS = 330_000;

/**
 * A row still `drafting` this long after it was made was abandoned: its
 * worker was stopped before it could write an ending. Whoever reads the row
 * next marks it failed.
 */
export const DRAFT_ABANDONED_AFTER_MS = DRAFT_TIME_LIMIT_MS + 60_000;

/** The draft's own fault, as distinct from Claude's. */
export const DRAFT_FAILED = 'DRAFT_FAILED';
/** The worker stopped before the draft ended. */
export const DRAFT_ABANDONED = 'DRAFT_ABANDONED';

export interface DraftJob {
  store: WillStore;
  willId: string;
  answers: WillAnswers;
  /** South Africa's date when the draft was asked for, as YYYY-MM-DD. */
  today: string;
  askFor: AskFor;
  /** Sends a draft that threw to the issues dashboard. Its own failure is ignored. */
  report: (error: unknown) => Promise<void>;
  /**
   * Tells the client's adviser the will is held for them (`held-alert.ts`).
   * Called once, only when the draft is stored as held. Its own failure is
   * ignored: the will is on the adviser's list either way.
   */
  tellAdviser?: () => Promise<void>;
}

async function draft(job: DraftJob): Promise<DraftResult> {
  const ask = job.askFor(Date.now() + DRAFT_TIME_LIMIT_MS);
  const outcome = await draftWill(job.answers, job.today, ask);
  switch (outcome.status) {
    case 'ready':
    case 'held_for_review':
      return { status: outcome.status, will: outcome.will };
    case 'needs_adviser':
      return { status: 'needs_adviser', findings: outcome.findings };
    case 'blocked':
      // The route refuses blocked answers before it stores a row, on the same
      // date, so this is a fault here and not a finding for the client.
      throw new Error('Answers that were stored for drafting have a blocker');
  }
}

export async function runDraft(job: DraftJob): Promise<void> {
  let result: DraftResult;
  try {
    result = await draft(job);
  } catch (error: unknown) {
    const failure = claudeFailureCode(error) ?? DRAFT_FAILED;
    console.error(
      `[WILLS] draft ${job.willId} failed (${failure}):`,
      error instanceof Error ? error.message : error,
    );
    result = { status: 'failed', failure };
    // Claude's own words stay in the log (`claude.ts`): they can carry request
    // ids and hints about the key. The dashboard gets the code.
    const claudes = claudeFailureCode(error) !== null;
    await job
      .report(claudes ? new Error(`The draft of a will failed: ${failure}`) : error)
      .catch(() => undefined);
  }

  let written = false;
  try {
    written = await job.store.finish(job.willId, result);
    if (!written) {
      console.warn(
        `[WILLS] draft ${job.willId} ended as ${result.status} after it was given up on`,
      );
    }
  } catch (error: unknown) {
    // The row stays `drafting` and is marked abandoned when it is next read.
    console.error(
      `[WILLS] draft ${job.willId} ended as ${result.status} but could not be stored:`,
      error instanceof Error ? error.message : error,
    );
  }

  // Only a held will that was stored is waiting for anyone. One given up on
  // is marked failed, and one that could not be stored is not on the list.
  if (written && result.status === 'held_for_review' && job.tellAdviser) {
    await job.tellAdviser().catch((error: unknown) => {
      console.error(
        `[WILLS] draft ${job.willId} is held but the adviser could not be told:`,
        error instanceof Error ? error.message : error,
      );
    });
  }
}
