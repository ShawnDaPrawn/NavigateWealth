/**
 * The will written out: the plan's clauses in order, drafted text in its
 * place, and every token replaced by what it stands for.
 *
 * Run: npx vitest run src/shared/wills
 */
import { describe, expect, it } from 'vitest';

import type { WillAnswers } from '../answers';
import { assessWill } from '../assess';
import type { DraftItem } from '../draft/draftTasks';
import { planWill } from '../draft/plan';
import { writeWill } from '../draft/writeWill';
import { bequest, simpleWill, TODAY } from './fixtures';

function planned(answers: WillAnswers) {
  const plan = planWill(answers, assessWill(answers, TODAY));
  const items = plan.clauses.flatMap((clause) => (clause.kind === 'drafted' ? clause.items : []));
  return { plan, items };
}

/** A paragraph that passes the check: every token of the item, and no figure. */
const sound = (item: DraftItem): string[] => [
  `I leave ${item.requiredTokens.join(' and ')} as this clause says.`,
];

const draftedBy = (items: DraftItem[], write = sound) =>
  new Map(items.map((item) => [item.id, write(item)]));

const everyParagraph = (will: ReturnType<typeof writeWill>) =>
  will.clauses.flatMap((clause) => clause.paragraphs);

describe('writeWill', () => {
  it('writes the plan out in order, numbered from one, with no token left', () => {
    const answers = simpleWill({ bequests: [bequest()] });
    const { plan, items } = planned(answers);

    const will = writeWill(answers, plan, draftedBy(items));

    expect(will.title).toBe('Last Will and Testament');
    expect(will.opening).toContain('Thandi Mokoena');
    expect(will.clauses.map((clause) => clause.heading)).toEqual(
      plan.clauses.map((clause) => clause.heading),
    );
    expect(will.clauses.map((clause) => clause.number)).toEqual(plan.clauses.map((_, i) => i + 1));
    expect(everyParagraph(will).join('\n')).not.toMatch(/\[\[|\]\]/);
    expect(will.attestation).toBe(plan.attestation);
  });

  it('puts what was drafted under the clause it was drafted for', () => {
    const answers = simpleWill({ bequests: [bequest()] });
    const { plan, items } = planned(answers);

    const will = writeWill(answers, plan, draftedBy(items));

    const gifts = will.clauses[plan.clauses.findIndex((clause) => clause.id === 'gifts')];
    expect(gifts.paragraphs).toHaveLength(1);
    expect(gifts.paragraphs[0]).toContain('my wedding ring');
    expect(gifts.paragraphs[0]).toContain('Lerato Mokoena');
  });

  it('gives a person their identity number once, where the will first names them', () => {
    const answers = simpleWill({ bequests: [bequest()] });
    const { plan, items } = planned(answers);

    const text = everyParagraph(writeWill(answers, plan, draftedBy(items))).join('\n');

    expect(text.split('8506150123089')).toHaveLength(2);
    expect(text.split('Lerato Mokoena').length).toBeGreaterThan(2);
  });

  it('drops blank paragraphs and the space around the others', () => {
    const answers = simpleWill();
    const { plan, items } = planned(answers);

    const will = writeWill(
      answers,
      plan,
      draftedBy(items, (item) => ['  ', `  ${sound(item)[0]}  `, '']),
    );

    const residue = will.clauses[plan.clauses.findIndex((clause) => clause.id === 'residue')];
    expect(residue.paragraphs).toHaveLength(1);
    expect(residue.paragraphs[0]).toMatch(/^I leave .* says\.$/);
  });

  it.each([
    ['nothing was drafted for an item', (): string[] => []],
    ['the draft leaves a token out', (): string[] => ['I leave everything to my family.']],
    [
      'the draft carries a figure of its own',
      (item: DraftItem): string[] => [`${sound(item)[0]} I also leave R5 000 to my neighbour.`],
    ],
  ])('refuses to write a will when %s', (_why, write) => {
    const answers = simpleWill();
    const { plan, items } = planned(answers);

    expect(() => writeWill(answers, plan, draftedBy(items, write))).toThrow(
      /residue cannot be written out/,
    );
  });
});
