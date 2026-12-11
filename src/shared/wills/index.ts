/**
 * The will builder's shared core: what a client answers, and what the law
 * makes of it. Used by the client portal questionnaire and by the server that
 * drafts and issues the will.
 */
export * from './answers.ts';
export * from './assess.ts';
export * from './issues.ts';
export * from './willLaw.ts';
export { ageOn, type WillFacts } from './facts.ts';
export { readSaId } from './saId.ts';
