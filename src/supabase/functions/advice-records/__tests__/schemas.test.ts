// @vitest-environment node
import { expect, it } from 'vitest';
import { answerTo } from '../../../../components/admin/modules/advice-engine/records/contentChanges.ts';
import { ADVICE_CONTRACTS } from '../../../../shared/advice-records/contracts/index.ts';
import { recordGaps } from '../../../../shared/advice-records/gaps.ts';
import { untouched } from '../../../../shared/advice-records/__tests__/sampleRecord.ts';
import { ContentSchema } from '../schemas.ts';

// A save that is refused stays refused until somebody shortens the text, and
// nobody can finish the record until then.
it('takes as much as the field of an open point lets in', () => {
  for (const { id } of ADVICE_CONTRACTS) {
    let content = untouched([id]);
    for (const gap of recordGaps(content)) {
      const answer = answerTo(gap, content);
      if (answer) content = answer.set('x'.repeat(answer.maxLength))(content);
    }
    expect(ContentSchema.safeParse(content).error?.issues, id).toBeUndefined();
  }
});

it('takes a pasted list of many lines', () => {
  const content = untouched(['gap-cover']);
  const goals = recordGaps(content).find(({ field }) => field === 'objectives')!;
  const pasted = Array.from({ length: 60 }, (_, at) => `Goal ${at + 1}`).join('\n');
  const after = answerTo(goals, content)!.set(pasted)(content);
  expect(ContentSchema.safeParse(after).success).toBe(true);
});
