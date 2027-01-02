// @vitest-environment node
import { expect, it } from 'vitest';
import { answerTo } from '../../../../components/admin/modules/advice-engine/records/contentChanges.ts';
import { ADVICE_CONTRACTS } from '../../../../shared/advice-records/contracts/index.ts';
import { recordGaps } from '../../../../shared/advice-records/gaps.ts';
import { emptyTopic } from '../../../../shared/advice-records/record.ts';
import { untouched } from '../../../../shared/advice-records/__tests__/sampleRecord.ts';
import { tidyContract } from '../contract-store.ts';
import { ContentSchema, ContractSchema } from '../schemas.ts';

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

it('takes a record of a contract whose every text is as long as the editor lets it be', () => {
  const [line, name] = [['x'.repeat(2000)], ['x'.repeat(300)]];
  const sent = ContractSchema.parse({
    ...{ version: 0, hidden: false },
    contract: {
      ...{ group: 'Risk cover', title: 'x'.repeat(120), about: 'x'.repeat(300) },
      questions: [{ label: '', ask: 'x'.repeat(1000) }],
      ...{ covers: line, compares: name, costs: name, disclosures: line, documents: line },
      rules: line,
    },
  });
  const contract = tidyContract('own', sent.contract);
  expect(ContractSchema.safeParse({ ...sent, contract }).error?.issues).toBeUndefined();
  const content = { ...untouched(['gap-cover']), topics: [emptyTopic(contract, [])] };
  const [{ id }] = contract.questions;
  content.topics[0].answers[id] = 'Yes';
  expect(ContentSchema.safeParse(content).error?.issues).toBeUndefined();
});
