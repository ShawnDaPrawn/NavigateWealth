/**
 * Drafts a will from a set of answers.
 *
 *   answers -> rules -> plan -> Claude drafts the items -> code checks them
 *           -> one redraft of what failed -> written out
 *
 * The rules decide whether there is a will to draft and what it must contain.
 * Claude writes only the gifts and the rest of the estate, from tokens. Code
 * reads every item it wrote (`checkDraft`); whatever fails is drafted once
 * more, with what was wrong. If that fails too, no will is produced: the
 * outcome says an adviser is needed, and why.
 *
 * `ask` is passed in, so the whole of this runs in a test with no network.
 */
import { z } from 'npm:zod@4.6.5';

import {
  assessWill,
  checkDraft,
  planWill,
  writeWill,
  type DraftItem,
  type WillAnswers,
  type WillAssessment,
  type WrittenWill,
} from '../../../shared/wills/index.ts';
import type { AskClaude } from './claude.ts';
import { DRAFTING_SYSTEM, draftingMessage, redraftMessage, type LabelOf } from './prompts.ts';

export type AssessmentSummary = Pick<
  WillAssessment,
  'complexity' | 'canIssue' | 'heldForReview' | 'issues'
>;

/** Why an item could not be issued as drafted. */
export interface DraftFinding {
  itemId: string;
  /** What read the item: `check` is the code's reading (`checkDraft`). */
  source: 'check';
  problem: string;
}

export type DraftOutcome =
  /** The answers have a blocker. Nothing was sent to a model. */
  | { status: 'blocked'; assessment: AssessmentSummary }
  /** A will, for the client now or for an adviser first if the rules hold it. */
  | { status: 'ready' | 'held_for_review'; assessment: AssessmentSummary; will: WrittenWill }
  /** Two drafts failed. There is no will; an adviser drafts these items. */
  | { status: 'needs_adviser'; assessment: AssessmentSummary; findings: DraftFinding[] };

const DRAFT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          paragraphs: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'paragraphs'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

const DraftAnswer = z.object({
  items: z.array(z.object({ id: z.string(), paragraphs: z.array(z.string()) })),
});

type Drafted = Map<string, string[]>;

/**
 * What each item is called in a request: `item-1`, `item-2`, ... in the order
 * of the will, and the same in the redraft as in the first draft.
 *
 * An item's own id never leaves this function. A gift's id is `bequest:<id>`,
 * and that `<id>` is whatever the client's browser sent, so it could spell
 * out a name or an identity number (GUIDELINES §24.2).
 */
function labelItems(items: readonly DraftItem[]): LabelOf {
  const labels = new Map(items.map((item, index) => [item.id, `item-${index + 1}`]));
  return (item) => {
    const label = labels.get(item.id);
    if (!label) throw new Error('An item was sent for drafting that is not part of this will');
    return label;
  };
}

/** One drafting request. An item the model left out comes back with no paragraphs. */
async function draft(
  ask: AskClaude,
  purpose: 'draft' | 'redraft',
  user: string,
  items: readonly DraftItem[],
  labelOf: LabelOf,
): Promise<Drafted> {
  const answer = await ask({
    purpose,
    system: DRAFTING_SYSTEM,
    user,
    schema: DRAFT_SCHEMA,
    read: (value) => DraftAnswer.parse(value),
  });
  // The answer names each item by its label; the will keeps it under its id.
  const written = new Map(answer.items.map((item) => [item.id, item.paragraphs]));
  return new Map(items.map((item) => [item.id, written.get(labelOf(item)) ?? []]));
}

/** What is wrong with a set of drafted items, if anything. */
function examine(items: readonly DraftItem[], drafted: Drafted): DraftFinding[] {
  return items.flatMap((item) =>
    checkDraft(item, drafted.get(item.id) ?? []).map((problem): DraftFinding => ({
      itemId: item.id,
      source: 'check',
      problem: problem.detail,
    })),
  );
}

export async function draftWill(
  answers: WillAnswers,
  today: string,
  ask: AskClaude,
): Promise<DraftOutcome> {
  const full = assessWill(answers, today);
  const assessment: AssessmentSummary = {
    complexity: full.complexity,
    canIssue: full.canIssue,
    heldForReview: full.heldForReview,
    issues: full.issues,
  };
  if (!full.canIssue) return { status: 'blocked', assessment };

  const plan = planWill(answers, full);
  const items = plan.clauses.flatMap((clause) => (clause.kind === 'drafted' ? clause.items : []));

  const labelOf = labelItems(items);

  const drafted = await draft(ask, 'draft', draftingMessage(items, labelOf), items, labelOf);
  let findings = examine(items, drafted);

  if (findings.length > 0) {
    const failed = items.filter((item) => findings.some((finding) => finding.itemId === item.id));
    const corrections = failed.map((item) => ({
      item,
      paragraphs: drafted.get(item.id) ?? [],
      problems: findings
        .filter((finding) => finding.itemId === item.id)
        .map((finding) => finding.problem),
    }));
    const redrafted = await draft(
      ask,
      'redraft',
      redraftMessage(corrections, labelOf),
      failed,
      labelOf,
    );
    for (const [id, paragraphs] of redrafted) drafted.set(id, paragraphs);
    // The items that passed the first time are not read again.
    findings = examine(failed, drafted);
  }

  if (findings.length > 0) return { status: 'needs_adviser', assessment, findings };
  return {
    status: full.heldForReview ? 'held_for_review' : 'ready',
    assessment,
    will: writeWill(answers, plan, drafted),
  };
}
