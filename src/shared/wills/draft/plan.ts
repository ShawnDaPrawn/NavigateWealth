/**
 * The plan of a will: every clause a set of answers requires, in the order it
 * is read.
 *
 * `planWill` turns answers the rules have passed into the document's skeleton.
 * A fixed clause arrives complete. A drafted clause arrives as the list of
 * things it must say, for a model to put into sentences (`draftTasks.ts`).
 * Nothing here calls a model, and nothing in a clause is a name: people,
 * assets, amounts and shares are tokens until the will is written out
 * (`tokens.ts`).
 *
 * The server drafts from this plan, checks each draft against its task
 * (`checkDraft.ts`) and writes the will out. The questionnaire can show the
 * plan to the client as the outline of the will they are about to receive.
 *
 * Pure.
 */
import type { WillAnswers } from '../answers.ts';
import type { WillAssessment } from '../assess.ts';
import { type DraftedClause, giftsClause, residueClause } from './draftTasks.ts';
import {
  ATTESTATION,
  type ClauseContext,
  executorClause,
  familyClause,
  type FixedClause,
  guardianClause,
  meaningClause,
  openingWords,
  protectionClause,
  revocationClause,
  wishesClause,
  youngHeirsClause,
} from './fixedClauses.ts';
import { tokensFor, type WillTokens } from './tokens.ts';

export type PlannedClause = FixedClause | DraftedClause;

export interface WillPlan {
  title: string;
  /** The sentence that names the testator. Written by code, in full. */
  opening: string;
  /** Numbered from 1 in this order. */
  clauses: PlannedClause[];
  attestation: typeof ATTESTATION;
  tokens: WillTokens;
}

/**
 * Plans the will for answers that `assessWill` has passed.
 *
 * Throws when the assessment has a blocker: a will is never planned, and so
 * never drafted, from answers the rules refuse.
 */
export function planWill(answers: WillAnswers, assessment: WillAssessment): WillPlan {
  if (!assessment.canIssue) {
    throw new Error('A will cannot be planned while the answers have a blocker');
  }
  const tokens = tokensFor(answers);
  const context: ClauseContext = { answers, facts: assessment.facts, tokens };

  const clauses = [
    revocationClause(context),
    familyClause(context),
    executorClause(context),
    meaningClause(),
    giftsClause(context),
    residueClause(context),
    youngHeirsClause(context),
    guardianClause(context),
    protectionClause(context),
    wishesClause(context),
  ].filter((planned): planned is PlannedClause => planned !== null);

  return {
    title: 'Last Will and Testament',
    opening: openingWords(answers),
    clauses,
    attestation: ATTESTATION,
    tokens,
  };
}
