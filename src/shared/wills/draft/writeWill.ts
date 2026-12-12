/**
 * Writes the will out in full: the plan's clauses in reading order, with every
 * token replaced by what it stands for.
 *
 * This is the only place drafted text and a client's details meet, and it
 * happens after the model has finished. A drafted item is checked once more
 * here (`checkDraft`), so text that drops a beneficiary or carries a figure of
 * its own cannot be written out whatever the caller did before.
 *
 * Pure.
 */
import type { WillAnswers } from '../answers.ts';
import { checkDraft } from './checkDraft.ts';
import type { WillPlan } from './plan.ts';
import { createResolver } from './tokens.ts';

export interface WrittenClause {
  /** Its number in the will, from 1. */
  number: number;
  heading: string;
  /** In reading order; the renderer numbers them 1.1, 1.2 and so on. */
  paragraphs: string[];
}

export interface WrittenWill {
  title: string;
  opening: string;
  clauses: WrittenClause[];
  attestation: WillPlan['attestation'];
}

/** What was drafted for each item, by item id (`bequest:<id>` or `residue`). */
export type DraftedText = ReadonlyMap<string, readonly string[]>;

export function writeWill(answers: WillAnswers, plan: WillPlan, drafted: DraftedText): WrittenWill {
  // One resolver for the whole will, used in reading order: it names a person
  // in full the first time and by name after that.
  const resolve = createResolver(answers, plan.tokens);

  const clauses = plan.clauses.map((clause, index): WrittenClause => {
    const paragraphs =
      clause.kind === 'fixed'
        ? clause.paragraphs
        : clause.items.flatMap((item) => {
            const written = (drafted.get(item.id) ?? [])
              .map((paragraph) => paragraph.trim())
              .filter(Boolean);
            const problems = checkDraft(item, written);
            if (problems.length > 0) {
              throw new Error(
                `The draft of ${item.id} cannot be written out: ${problems.map((problem) => problem.detail).join(' ')}`,
              );
            }
            return written;
          });
    return { number: index + 1, heading: clause.heading, paragraphs: paragraphs.map(resolve) };
  });

  return { title: plan.title, opening: plan.opening, clauses, attestation: plan.attestation };
}
