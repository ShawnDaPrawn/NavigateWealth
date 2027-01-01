import { describe, expect, it } from 'vitest';
import { ADVICE_CONTRACTS } from '../../../../../../shared/advice-records/contracts';
import { recordGaps, type Gap } from '../../../../../../shared/advice-records/gaps';
import {
  sampleContent,
  untouched,
} from '../../../../../../shared/advice-records/__tests__/sampleRecord';
import { answerTo, checked, openLines } from '../contentChanges';

const same = (a: Gap) => (b: Gap) =>
  a.kind === b.kind && a.topicId === b.topicId && a.field === b.field;

describe('an open point', () => {
  it('is closed from the list, whatever it asks, in every contract', () => {
    for (const { id } of ADVICE_CONTRACTS) {
      const content = untouched([id]);
      for (const gap of recordGaps(content)) {
        const answer = answerTo(gap, content);
        const after = answer
          ? answer.set('First line\nSecond line')(content)
          : openLines(gap, content).reduce((now, { none }) => none(now), content);
        const closed = !recordGaps(after).some(same(gap));
        // The products that were looked at have fields of their own, in the topic.
        expect(closed, `${id}: ${gap.label}`).toBe(gap.kind !== 'options');
        if (answer) expect(answerTo(gap, after)?.value).toBe('First line\nSecond line');
      }
    }
  });

  it('keeps what is known when the other side does not apply', () => {
    const content = untouched(['risk-replacement']);
    content.topics[0].comparison[0].current = 'Old Oak, Life Plan';
    const gap = recordGaps(content).find(({ kind }) => kind === 'comparison')!;
    const [first] = openLines(gap, content);
    expect(first.none(content).topics[0].comparison[0]).toEqual({
      feature: first.name,
      current: 'Old Oak, Life Plan',
      proposed: 'Does not apply',
    });
  });
});

it('takes one amount off the list to check, in its own topic only', () => {
  const content = sampleContent();
  const figure = 'R168';
  content.toCheck = [
    { topicId: 'a', figure },
    { topicId: null, figure },
  ];
  expect(checked(content.toCheck[0])(content).toCheck).toEqual([{ topicId: null, figure }]);
});
