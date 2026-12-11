/**
 * The plan of a will: every clause code writes for a set of answers, in the
 * order it is read.
 *
 * `planWill` turns answers the rules have passed into the document's skeleton:
 * the opening words, the fixed clauses and the attestation. Nothing here calls
 * a model, and nothing in a clause is a name: people are tokens until the will
 * is written out (`tokens.ts`).
 *
 * The gifts of particular things and the rest of the estate are not in the
 * plan yet. They differ too much from one client to the next for a fixed
 * clause, and are planned as tasks for a model (ROADMAP §9d).
 *
 * Pure.
 */
import type { WillAnswers } from '../answers.ts';
import type { WillAssessment } from '../assess.ts';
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

export type PlannedClause = FixedClause;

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
