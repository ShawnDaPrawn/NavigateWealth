/**
 * Drafting a will: what is sent to the model, the two readings of what comes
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

type Verdict = { verdict: 'pass' | 'fail'; problems: string[] };
type Review = (item: DraftItem) => Verdict;

const passes: Review = () => ({ verdict: 'pass', problems: [] });
const failsFor =
  (id: string, ...problems: string[]): Review =>
  (item) =>
    item.id === id ? { verdict: 'fail', problems } : passes(item);

/** The items a request names, by the label each goes by in it (`item-1`, ...). */
const labelsIn = (user: string): string[] =>
  [...user.matchAll(/^Item id: (\S+)$/gm)].map((match) => match[1]);

/**
 * Stands in for the model. Each drafting request is answered by the next
 * writer in `drafts` and each review by the next reviewer in `reviews` (a
 * review with no reviewer left passes everything), for exactly the items the
 * request names. `ids` is the will's own id for each of those items, which
 * the request itself never carries.
 */
function scripted(answers: WillAnswers, drafts: Write[], reviews: Review[] = []) {
  const items = itemsOf(answers);
  const itemCalled = (label: string) => items[Number(label.replace('item-', '')) - 1];
  const asked: Array<{ purpose: string; system: string; user: string; ids: string[] }> = [];
  let drafted = 0;
  let reviewed = 0;
  const ask: AskClaude = async (question) => {
    const labels = labelsIn(question.user);
    asked.push({
      purpose: question.purpose,
      system: question.system,
      user: question.user,
      ids: labels.map((label) => itemCalled(label).id),
    });
    if (question.purpose === 'review') {
      const review = reviews[reviewed++] ?? passes;
      return question.read({
        items: labels.map((label) => ({ id: label, ...review(itemCalled(label)) })),
      });
    }
    const write = drafts[drafted++];
    if (!write)
      throw new Error(`The model was asked a ${question.purpose} the test did not expect`);
    return question.read({
      items: labels.map((label) => ({ id: label, paragraphs: write(itemCalled(label)) })),
    });
  };
  return { ask, asked, purposes: () => asked.map((request) => request.purpose) };
}

const giftAndResidue = () => simpleWill({ bequests: [bequest()] });
const giftWithFigure: Write = (item) => (item.id === 'residue' ? sound(item) : withFigure(item));

describe('draftWill', () => {
  it('drafts every item in one request, has them reviewed in another, and writes the will', async () => {
    const answers = giftAndResidue();
    const { ask, asked, purposes } = scripted(answers, [sound]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'review']);
    expect(asked[0].ids).toEqual(['bequest:gift-1', 'residue']);
    expect(asked[1].ids).toEqual(['bequest:gift-1', 'residue']);
    expect(asked[1].system).not.toBe(asked[0].system);
    // The reviewer is shown what was asked for beside what was written.
    expect(asked[1].user).toContain('Requirements:');
    expect(asked[1].user).toMatch(/Paragraphs:\n\(1\) I leave \[\[/);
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
    const { ask, asked, purposes } = scripted(answers, [sound]);

    await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'review']);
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

  it('never sends an id the client chose, in a draft, a review or a redraft', async () => {
    // A gift's id comes from the browser, and nothing stops it spelling out a
    // name and an identity number.
    const id = 'Thandi-Mokoena-8001015009087';
    const answers = simpleWill({
      bequests: [bequest(), bequest({ id, description: 'my gold watch' })],
    });
    const { ask, asked, purposes } = scripted(
      answers,
      [sound, sound],
      [failsFor(`bequest:${id}`, 'It can be read two ways.')],
    );

    const outcome = await draftWill(answers, TODAY, ask);

    expect(outcome.status).toBe('ready');
    expect(purposes()).toEqual(['draft', 'review', 'redraft', 'review']);
    expect(labelsIn(asked[0].user)).toEqual(['item-1', 'item-2', 'item-3']);
    expect(labelsIn(asked[1].user)).toEqual(['item-1', 'item-2', 'item-3']);
    // The redraft and its review call the item what the first request called it.
    expect(labelsIn(asked[2].user)).toEqual(['item-2']);
    expect(labelsIn(asked[3].user)).toEqual(['item-2']);
    expect(asked[2].ids).toEqual([`bequest:${id}`]);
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

  it('holds a will the rules hold for an adviser, drafted and reviewed all the same', async () => {
    const answers = simpleWill();
    answers.circumstances.hasForeignAssets = true;
    const { ask, purposes } = scripted(answers, [sound]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'review']);
    expect(outcome.status).toBe('held_for_review');
    expect(outcome).toHaveProperty('will');
  });

  it('keeps what the code refuses away from the reviewer, and redrafts it alone', async () => {
    const answers = giftAndResidue();
    const { ask, asked, purposes } = scripted(answers, [giftWithFigure, sound]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'review', 'redraft', 'review']);
    expect(asked[1].ids).toEqual(['residue']);
    expect(asked[2].ids).toEqual(['bequest:gift-1']);
    expect(asked[2].user).toContain('I also leave R5 000 to my neighbour.');
    expect(asked[2].user).toMatch(/What was wrong:\n- The draft writes 5, 000\./);
    // The residue passed both readings the first time, and is not read again.
    expect(asked[3].ids).toEqual(['bequest:gift-1']);
    expect(outcome.status).toBe('ready');
  });

  it('asks for no review of a draft in which the code refuses everything', async () => {
    const answers = giftAndResidue();
    const { ask, purposes } = scripted(answers, [withFigure, sound]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'redraft', 'review']);
    expect(outcome.status).toBe('ready');
  });

  it("redrafts what the reviewer fails, with the reviewer's reasons", async () => {
    const answers = giftAndResidue();
    const reason = 'Requirement 2 is missing: nothing says who takes if the heir dies first.';
    const { ask, asked, purposes } = scripted(
      answers,
      [sound, sound],
      [failsFor('residue', reason)],
    );

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'review', 'redraft', 'review']);
    expect(asked[2].ids).toEqual(['residue']);
    expect(asked[2].user).toContain(`What was wrong:\n- ${reason}`);
    expect(asked[3].ids).toEqual(['residue']);
    expect(outcome.status).toBe('ready');
  });

  it('gives up when the second draft fails a reading too, with no will and the reasons', async () => {
    const answers = giftAndResidue();
    const { ask, purposes } = scripted(
      answers,
      [sound, sound],
      [failsFor('residue', 'It can be read two ways.'), failsFor('residue', 'It still can.')],
    );

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'review', 'redraft', 'review']);
    expect(outcome.status).toBe('needs_adviser');
    expect(outcome).not.toHaveProperty('will');
    if (outcome.status !== 'needs_adviser') return;
    expect(outcome.findings).toEqual([
      { itemId: 'residue', source: 'review', problem: 'It still can.' },
    ]);
  });

  it('gives up when the second draft fails the code, without asking for a review of it', async () => {
    const answers = giftAndResidue();
    const { ask, purposes } = scripted(answers, [
      giftWithFigure,
      () => ['I leave everything I have to my family.'],
    ]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'review', 'redraft']);
    expect(outcome.status).toBe('needs_adviser');
    if (outcome.status !== 'needs_adviser') return;
    expect(outcome.findings[0]).toMatchObject({ itemId: 'bequest:gift-1', source: 'check' });
    expect(outcome.findings[0].problem).toMatch(/leaves out \[\[/);
  });

  it('counts a fail with no reason, and an item the reviewer skipped, as failed', async () => {
    const answers = giftAndResidue();
    const items = itemsOf(answers);
    const ask: AskClaude = async (question) => {
      const labels = labelsIn(question.user);
      if (question.purpose === 'review') {
        // Fails the gift (item-1) with a blank reason, and says nothing about
        // the residue (item-2).
        return question.read({
          items: labels
            .filter((label) => label === 'item-1')
            .map((label) => ({ id: label, verdict: 'fail', problems: [' '] })),
        });
      }
      return question.read({
        items: labels.map((label) => ({
          id: label,
          paragraphs: sound(items[Number(label.replace('item-', '')) - 1]),
        })),
      });
    };

    const outcome = await draftWill(answers, TODAY, ask);

    expect(outcome.status).toBe('needs_adviser');
    if (outcome.status !== 'needs_adviser') return;
    expect(outcome.findings).toEqual([
      { itemId: 'bequest:gift-1', source: 'review', problem: 'The review failed this item.' },
      { itemId: 'residue', source: 'review', problem: 'The review did not cover this item.' },
    ]);
  });

  it('treats an item the drafter left out as one that failed', async () => {
    const answers = giftAndResidue();
    const { ask, purposes } = scripted(answers, [
      (item) => (item.id === 'residue' ? sound(item) : []),
      (item) => (item.id === 'residue' ? sound(item) : []),
    ]);

    const outcome = await draftWill(answers, TODAY, ask);

    expect(purposes()).toEqual(['draft', 'review', 'redraft']);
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
