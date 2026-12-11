/**
 * Checks what a model wrote for a drafting task before it can enter a will.
 *
 * A draft is text with tokens. It passes only if it uses every token its task
 * requires and no other, writes no figure of its own, and stays within the
 * length a clause should have. What the sentences say is a second model's
 * review and, for a will held back, an adviser's; this check is the part code
 * can be certain of, and nothing that fails it is shown to a client.
 *
 * Each problem's `detail` is written to be handed back to the model for one
 * redraft.
 *
 * Pure.
 */
import type { DraftItem } from './draftTasks.ts';
import { tokensIn } from './tokens.ts';

export type DraftProblemCode =
  'empty' | 'too_long' | 'missing_token' | 'unknown_token' | 'broken_token' | 'figure';

export interface DraftProblem {
  code: DraftProblemCode;
  detail: string;
}

export const DRAFT_LIMITS = { paragraphs: 8, charactersPerParagraph: 1500 } as const;

const TOKEN = /\[\[[A-Z]+\d+\]\]/g;
/** What is left of a token that was mistyped: a stray bracket pair, or `[P1]`. */
const BROKEN_TOKEN = /\[\[|\]\]|\[[A-Z]+\d+\]/;
const NUMBER = /\d+(?:[.,]\d+)*/g;
/** A statute cited by number and year: "Act 60 of 2000". */
const CITATION = /\bAct \d+ of \d{4}\b/g;

export function checkDraft(item: DraftItem, paragraphs: readonly string[]): DraftProblem[] {
  const written = paragraphs.map((paragraph) => paragraph.trim()).filter(Boolean);
  if (written.length === 0) {
    return [{ code: 'empty', detail: 'Nothing was written for this item.' }];
  }

  const problems: DraftProblem[] = [];
  if (written.length > DRAFT_LIMITS.paragraphs) {
    problems.push({
      code: 'too_long',
      detail: `Write at most ${DRAFT_LIMITS.paragraphs} paragraphs; there are ${written.length}.`,
    });
  }
  if (written.some((paragraph) => paragraph.length > DRAFT_LIMITS.charactersPerParagraph)) {
    problems.push({
      code: 'too_long',
      detail: `Keep each paragraph under ${DRAFT_LIMITS.charactersPerParagraph} characters.`,
    });
  }

  const text = written.join('\n');
  const used = new Set(tokensIn(text));
  const required = new Set(item.requiredTokens);
  for (const token of required) {
    if (!used.has(token)) {
      problems.push({ code: 'missing_token', detail: `The draft leaves out ${token}.` });
    }
  }
  for (const token of used) {
    if (!required.has(token)) {
      problems.push({
        code: 'unknown_token',
        detail: `The draft uses ${token}, which is not part of this item.`,
      });
    }
  }
  if (BROKEN_TOKEN.test(text.replace(TOKEN, ' '))) {
    problems.push({
      code: 'broken_token',
      detail: 'A token is mistyped. Copy each token exactly, with both pairs of square brackets.',
    });
  }

  // A statute may be cited as the requirements cite it. The citation is
  // exempt as a phrase, not its numbers: "60" is allowed in "Act 60 of 2000"
  // and nowhere else. Any other figure would be the model's own, because
  // amounts and shares are tokens.
  let prose = text.replace(TOKEN, ' ');
  for (const citation of new Set(item.requirements.join(' ').match(CITATION) ?? [])) {
    prose = prose.split(citation).join(' ');
  }
  const invented = [...new Set(prose.match(NUMBER) ?? [])];
  if (invented.length > 0) {
    problems.push({
      code: 'figure',
      detail: `The draft writes ${invented.join(', ')}. Write no number, amount, age, date or clause number; use the tokens.`,
    });
  }
  return problems;
}
