/**
 * Drafting a will: what is sent to the model, what is done with what comes
 * back, and when there is no will.
 *
 * `ask` is scripted here, so no test reaches a model.
 *
 * Run: npx vitest run src/supabase/functions/wills
 */
import { describe, expect, it, vi } from 'vitest';

import {
  assessWill,
  planWill,
  type DraftItem,
  type WillAnswers,
} from '../../../../shared/wills/index';
import { bequest, simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';
import { ClaudeAnswerError, type AskClaude } from '../claude';
import { draftWill } from '../draftWill';

type Write = (item: DraftItem) => string[];

const sound: Write = (item) => [
  `I leave ${item.requiredTokens.join(' and ')} as this clause says.`,
];
const withFigure: Write = (item) => [`${sound(item)[0]} I also leave R5 000 to my neighbour.`];

function itemsOf(answers: WillAnswers): DraftItem[] {
  return planWill(answers, assessWill(answers, TODAY)).clauses.flatMap((clause) =>
    clause.kind === 'drafted' ? clause.items : [],
  );
}

/** The items a request names, by the label each goes by in it (`item-1`, ...). */
const labelsIn = (user: string): string[] =>
  [...user.matchAll(/^Item id: (\S+)$/gm)].map((match) => match[1]);

/**
 * Stands in for the model. Each request is answered by the next writer in
 * `script`, for exactly the items the request names. `ids` is the will's own
 * id for each of those items, which the request itself never carries.
 */
function scripted(answers: WillAnswers, script: Write[]) {
  const items = itemsOf(answers);
  const itemCalled = (label: string) => items[Number(label.replace('item-', '')) - 1];
  const asked: Array<{ purpose: string; system: string; user: string; ids: string[] }> = [];
  const ask: AskClaude = async (question) => {
    const labels = labelsIn(question.user);
    asked.push({
      purpose: question.purpose,
      system: question.system,
      user: question.user,
      ids: labels.map((label) => itemCalled(label).id),
    });
    const write = script[asked.length - 1];
    if (!write)
      throw new Error(`The model was asked a ${question.purpose} the test did not expect`);
    return question.read({
      items: labels.map((label) => ({ id: label, paragraphs: write(itemCalled(label)) })),
    });
  };
  return { ask, asked };
}

const giftAndResidue = () => simpleWill({ bequests: [bequest()] });

describe('draftWill', () => {
  it('drafts every item in one request and writes the will out', async () => {
    const answers = giftAndResidue();
    const { ask, asked } = scripted(answers, [sound]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(asked.map((request) => request.purpose)).toEqual(['draft']);
    expect(asked[0].ids).toEqual(['bequest:gift-1', 'residue']);
    expect(outcome.status).toBe('ready');
    if (outcome.status !== 'ready') return;
    const text = outcome.will.clauses.flatMap((clause) => clause.paragraphs).join('\n');
    expect(text).toContain('my wedding ring');
    expect(text).toContain('Lerato Mokoena (identity number 8506150123089)');
    expect(text).not.toMatch(/\[\[|\]\]/);
    expect(outcome.assessment).toMatchObject({ canIssue: true, heldForReview: false });
  });

  it('sends the model tokens, and nothing that identifies anyone', async () => {
    const answers = simpleWill({
      bequests: [bequest({ type: 'cash', description: 'a cash gift', amount: 25000 })],
    });
    const { ask, asked } = scripted(answers, [sound]);

    await draftWill(answers, TODAY, ask);

    const sent = asked.map((request) => `${request.system}\n${request.user}`).join('\n');
    expect(sent).toMatch(/\[\[P\d+\]\]/);
    for (const secret of [
      'Thandi',
      'Mokoena',
      'Lerato',
      'Tshwane Animal Shelter',
      '8001015009087',
      '8506150123089',
      'Jacaranda',
      '1980',
      '25000',
      '25 000',
      'a cash gift',
    ]) {
      expect(sent).not.toContain(secret);
    }
  });

  it('never sends an id the client chose, in the draft or the redraft', async () => {
    // A gift's id comes from the browser, and nothing stops it spelling out a
    // name and an identity number.
    const id = 'Thandi-Mokoena-8001015009087';
    const answers = simpleWill({
      bequests: [bequest(), bequest({ id, description: 'my gold watch' })],
    });
    const { ask, asked } = scripted(answers, [
      (item) => (item.id === `bequest:${id}` ? withFigure(item) : sound(item)),
      sound,
    ]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(outcome.status).toBe('ready');
    expect(asked.map((request) => request.purpose)).toEqual(['draft', 'redraft']);
    expect(labelsIn(asked[0].user)).toEqual(['item-1', 'item-2', 'item-3']);
    // The redraft calls the item what the first request called it.
    expect(labelsIn(asked[1].user)).toEqual(['item-2']);
    expect(asked[1].ids).toEqual([`bequest:${id}`]);
    for (const request of asked) {
      for (const secret of [id, 'Thandi', 'Mokoena', '8001015009087', 'bequest:']) {
        expect(request.user).not.toContain(secret);
      }
    }
    if (outcome.status !== 'ready') return;
    const text = outcome.will.clauses.flatMap((clause) => clause.paragraphs).join('\n');
    expect(text).toContain('my gold watch');
  });

  it('asks no model when the answers have a blocker', async () => {
    const answers = simpleWill();
    answers.residue.heirs = [{ personId: 'sister', sharePercent: 60 }];
    const ask = vi.fn<AskClaude>();

    const outcome = await draftWill(answers, TODAY, ask);

    expect(outcome.status).toBe('blocked');
    expect(outcome.assessment.issues.map((issue) => issue.code)).toContain('RESIDUE_NOT_100');
    expect(ask).not.toHaveBeenCalled();
  });

  it('holds a will the rules hold for an adviser, drafted all the same', async () => {
    const answers = simpleWill();
    answers.circumstances.hasForeignAssets = true;
    const { ask } = scripted(answers, [sound]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(outcome.status).toBe('held_for_review');
    expect(outcome).toHaveProperty('will');
  });

  it('drafts a failed item once more, alone, and says what was wrong with it', async () => {
    const answers = giftAndResidue();
    const { ask, asked } = scripted(answers, [
      (item) => (item.id === 'residue' ? sound(item) : withFigure(item)),
      sound,
    ]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(asked.map((request) => request.purpose)).toEqual(['draft', 'redraft']);
    expect(asked[1].ids).toEqual(['bequest:gift-1']);
    expect(asked[1].user).toContain('I also leave R5 000 to my neighbour.');
    expect(asked[1].user).toMatch(/What was wrong:\n- The draft writes 5, 000\./);
    expect(outcome.status).toBe('ready');
  });

  it('gives up after the second draft fails, with no will and the reasons', async () => {
    const answers = giftAndResidue();
    const { ask, asked } = scripted(answers, [
      (item) => (item.id === 'residue' ? sound(item) : withFigure(item)),
      () => ['I leave everything I have to my family.'],
    ]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(asked).toHaveLength(2);
    expect(outcome.status).toBe('needs_adviser');
    expect(outcome).not.toHaveProperty('will');
    if (outcome.status !== 'needs_adviser') return;
    expect(new Set(outcome.findings.map((finding) => finding.itemId))).toEqual(
      new Set(['bequest:gift-1']),
    );
    expect(outcome.findings[0]).toMatchObject({ source: 'check' });
    expect(outcome.findings[0].problem).toMatch(/leaves out \[\[/);
  });

  it('treats an item the model left out as one that failed', async () => {
    const answers = giftAndResidue();
    const items = new Map(itemsOf(answers).map((item) => [item.id, item]));
    const purposes: string[] = [];
    const ask: AskClaude = async (question) => {
      purposes.push(question.purpose);
      const residue = items.get('residue') as DraftItem;
      // Both times, the answer covers the residue (the second item) and
      // forgets the gift.
      return question.read({ items: [{ id: 'item-2', paragraphs: sound(residue) }] });
    };

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes).toEqual(['draft', 'redraft']);
    expect(outcome.status).toBe('needs_adviser');
    if (outcome.status !== 'needs_adviser') return;
    expect(outcome.findings).toEqual([
      { itemId: 'bequest:gift-1', source: 'check', problem: 'Nothing was written for this item.' },
    ]);
  });

  it('lets a failure to get an answer reach the caller', async () => {
    const ask: AskClaude = async () => {
      throw new ClaudeAnswerError('declined', 'cyber');
    };

    await expect(draftWill(simpleWill(), TODAY, ask)).rejects.toBeInstanceOf(ClaudeAnswerError);
  });
});
