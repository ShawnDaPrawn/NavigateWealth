/**
 * Drafts a will from a set of answers.
 *
 *   answers -> rules -> plan -> Claude drafts the items -> code checks them
 *           -> Claude reviews them -> one redraft of what failed -> written out
 *
 * The rules decide whether there is a will to draft and what it must contain.
 * Claude writes only the gifts and the rest of the estate, from tokens. Code
 * reads every item it wrote (`checkDraft`), and a second, separate request
 * reads the items against their requirements as a reviewer who did not write
 * them. Whatever fails either reading is drafted once more, with what was
 * wrong. If that fails too, no will is produced: the outcome says an adviser
 * is needed, and why.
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
import {
  DRAFTING_SYSTEM,
  REVIEW_SYSTEM,
  draftingMessage,
  redraftMessage,
  reviewMessage,
  type LabelOf,
} from './prompts.ts';

export type AssessmentSummary = Pick<
  WillAssessment,
  'complexity' | 'canIssue' | 'heldForReview' | 'issues'
>;

/** Why an item could not be issued as drafted. */
export interface DraftFinding {
  itemId: string;
  /** `check` is the code's reading (`checkDraft`), `review` the second request's. */
  source: 'check' | 'review';
  problem: string;
}

export type DraftOutcome =
  /** The answers have a blocker. Nothing was sent to a model. */
  | { status: 'blocked'; assessment: AssessmentSummary }
  /** A will, for the client now or for an adviser first if the rules hold it. */
  | { status: 'ready' | 'held_for_review'; assessment: AssessmentSummary; will: WrittenWill }
  /** Two drafts failed. There is no will; an adviser drafts these items. */
  | { status: 'needs_adviser'; assessment: AssessmentSummary; findings: DraftFinding[] };

const STRINGS = { type: 'array', items: { type: 'string' } } as const;

/** The schema of an answer that is a list of items, each with these fields. */
const itemsSchema = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, ...properties },
        required: ['id', ...Object.keys(properties)],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
});

const DRAFT_SCHEMA = itemsSchema({ paragraphs: STRINGS });
const REVIEW_SCHEMA = itemsSchema({
  verdict: { type: 'string', enum: ['pass', 'fail'] },
  problems: STRINGS,
});

const DraftAnswer = z.object({
  items: z.array(z.object({ id: z.string(), paragraphs: z.array(z.string()) })),
});

const ReviewAnswer = z.object({
  items: z.array(
    z.object({ id: z.string(), verdict: z.enum(['pass', 'fail']), problems: z.array(z.string()) }),
  ),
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

/**
 * Both readings of a set of drafted items. Code reads every item first. Only
 * the items it passes go to the reviewer, in one request, so the reviewer
 * never spends its attention on what a program has already refused. An item
 * the reviewer does not answer for has not been reviewed, and counts as failed.
 */
async function examine(
  ask: AskClaude,
  items: readonly DraftItem[],
  drafted: Drafted,
  labelOf: LabelOf,
): Promise<DraftFinding[]> {
  const findings: DraftFinding[] = [];
  const sound: DraftItem[] = [];
  for (const item of items) {
    const problems = checkDraft(item, drafted.get(item.id) ?? []);
    if (problems.length === 0) sound.push(item);
    for (const problem of problems) {
      findings.push({ itemId: item.id, source: 'check', problem: problem.detail });
    }
  }
  if (sound.length === 0) return findings;

  const review = await ask({
    purpose: 'review',
    system: REVIEW_SYSTEM,
    user: reviewMessage(sound, drafted, labelOf),
    schema: REVIEW_SCHEMA,
    read: (value) => ReviewAnswer.parse(value),
  });
  // The review names each item by its label, as the drafting answer does.
  const verdicts = new Map(review.items.map((item) => [item.id, item]));
  for (const item of sound) {
    const verdict = verdicts.get(labelOf(item));
    if (!verdict) {
      findings.push({
        itemId: item.id,
        source: 'review',
        problem: 'The review did not cover this item.',
      });
    } else if (verdict.verdict === 'fail') {
      const problems = verdict.problems.filter((problem) => problem.trim());
      for (const problem of problems.length > 0 ? problems : ['The review failed this item.']) {
        findings.push({ itemId: item.id, source: 'review', problem });
      }
    }
  }
  return findings;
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
  let findings = await examine(ask, items, drafted, labelOf);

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
    // The items that passed both readings the first time are not read again.
    findings = await examine(ask, failed, drafted, labelOf);
  }

  if (findings.length > 0) return { status: 'needs_adviser', assessment, findings };
  return {
    status: full.heldForReview ? 'held_for_review' : 'ready',
    assessment,
    will: writeWill(answers, plan, drafted),
  };
}
