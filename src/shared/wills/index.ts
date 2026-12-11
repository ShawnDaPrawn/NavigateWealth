/**
 * The will builder's shared core: what a client answers, what the law makes
 * of it, and the plan of the will that follows. Used by the client portal
 * questionnaire and by the server that drafts and issues the will.
 */
export * from './answers.ts';
export * from './assess.ts';
export * from './issues.ts';
export * from './willLaw.ts';
export { ageOn, type WillFacts } from './facts.ts';
export { readSaId } from './saId.ts';
export { type FixedClause, type FixedClauseId } from './draft/fixedClauses.ts';
export { planWill, type PlannedClause, type WillPlan } from './draft/plan.ts';
export { createResolver, tokensFor, tokensIn, type WillTokens } from './draft/tokens.ts';
