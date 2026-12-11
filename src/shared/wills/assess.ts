/**
 * The will builder's judgement of a set of answers.
 *
 * `assessWill` is the one entry point: it runs every rule and says whether a
 * will can be issued, whether an adviser must see it first, and how complex
 * the document needs to be. The questionnaire calls it as the client types,
 * and the server calls it again before drafting, so a will is never drafted
 * from answers the rules would refuse.
 *
 * Pure. The caller passes today's date as YYYY-MM-DD.
 */
import type { WillAnswers } from './answers.ts';
import { deriveFacts, type WillFacts } from './facts.ts';
import type { WillIssue } from './issues.ts';
import { bequestIssues, circumstanceIssues, minorIssues, residueIssues } from './rules/estate.ts';
import {
  executorIssues,
  guardianIssues,
  identityIssues,
  maritalIssues,
  peopleIssues,
} from './rules/people.ts';

/**
 * How much document the client's situation needs.
 *
 *  - `simple`: one adult leaving everything to adults.
 *  - `family`: a partner, children, a minor heir or a trust for one.
 *  - `complex`: anything a rule sends to an adviser.
 */
export type WillComplexity = 'simple' | 'family' | 'complex';

export interface WillAssessment {
  complexity: WillComplexity;
  /** No blocker: the answers are complete and sound enough to draft from. */
  canIssue: boolean;
  /** A drafted will waits for an adviser before the client receives it. */
  heldForReview: boolean;
  issues: WillIssue[];
  facts: WillFacts;
}

function complexityOf(answers: WillAnswers, facts: WillFacts, heldForReview: boolean) {
  if (heldForReview) return 'complex';
  const hasFamily =
    answers.marital.status === 'married' ||
    answers.marital.status === 'life_partner' ||
    answers.people.some((person) => person.relationship === 'child') ||
    facts.minorBeneficiaryIds.length > 0 ||
    answers.minors?.method === 'testamentary_trust';
  return hasFamily ? 'family' : 'simple';
}

export function assessWill(answers: WillAnswers, today: string): WillAssessment {
  const facts = deriveFacts(answers, today);
  const issues = [
    ...identityIssues(answers, facts),
    ...peopleIssues(answers, facts),
    ...maritalIssues(answers, facts),
    ...executorIssues(answers, facts),
    ...guardianIssues(answers, facts),
    ...bequestIssues(answers, facts),
    ...residueIssues(answers, facts),
    ...minorIssues(answers, facts),
    ...circumstanceIssues(answers),
  ];
  const heldForReview = issues.some((issue) => issue.severity === 'review');

  return {
    complexity: complexityOf(answers, facts, heldForReview),
    canIssue: !issues.some((issue) => issue.severity === 'blocker'),
    heldForReview,
    issues,
    facts,
  };
}
