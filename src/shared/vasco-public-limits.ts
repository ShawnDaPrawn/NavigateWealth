/**
 * The most messages the website's Ask Vasco may send with one question. The
 * server refuses more (`vasco-guardrails.ts`), so the page sends the newest
 * ones: a chat can run to all ten of a day's questions, and on into the next.
 */
export const VASCO_PUBLIC_MAX_MESSAGES = 12;
