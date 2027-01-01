// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('Deno', { env: { get: () => undefined } });

const { writeRecord } = await import('../write.ts');
import type { Question } from '../ask.ts';
import type { AdviceRecordContent } from '../../../../shared/advice-records/record.ts';
import { person, untouched } from '../../../../shared/advice-records/__tests__/sampleRecord.ts';

const TOPIC = 'risk-replacement';
const files = [
  {
    name: 'Quote for Cedar Example.pdf',
    text: 'CEDAR  EXAMPLE, ID 8001015009087, cedar@example.invalid, 082 123 4567. Cover R4,400,000 at R1,312 a month.',
  },
];

/** An answer in the shape that was asked for, with a word or two in every place. */
function fullAnswer({ schema, purpose }: Question): unknown {
  const fill = (part: Record<string, unknown>, name: string): unknown => {
    if (part.type === 'string') return `${purpose} ${name}`;
    if (part.type === 'array') return [fill(part.items as Record<string, unknown>, name)];
    return Object.fromEntries(
      Object.entries(part.properties as Record<string, Record<string, unknown>>).map(
        ([key, value]) => [key, fill(value, key)],
      ),
    );
  };
  return fill(schema, 'answer');
}

function record(over: Partial<AdviceRecordContent> = {}) {
  return {
    ...untouched([TOPIC, 'tax-free-investment']),
    notes: 'Cedar wants cheaper cover',
    ...over,
  };
}

async function write(
  content: AdviceRecordContent,
  over: {
    parts?: string[];
    again?: boolean;
    answer?: (question: Question) => unknown;
  } = {},
) {
  const asked: Question[] = [];
  const onError = vi.fn();
  const written = await writeRecord(content, {
    ...{ files, parts: over.parts, again: over.again ?? false, onError },
    ask: async (question) => {
      asked.push(question);
      return { value: (over.answer ?? fullAnswer)(question), model: 'a-model' };
    },
  });
  return { written, asked, onError, content: written.into(content) };
}

describe('the assistant writes a record', () => {
  it('fills in every topic, and then the opening parts from the advice', async () => {
    const { asked, content, written } = await write(record());
    expect(asked.map(({ purpose }) => purpose)).toEqual([TOPIC, 'tax-free-investment', 'overview']);
    expect(asked[2].user).toContain(`${TOPIC} recommendation`);
    const [topic] = content.topics;
    expect(Object.keys(topic.answers)).toEqual(topic.contract.questions.map(({ id }) => id));
    expect(topic.comparison.map(({ feature }) => feature)).toEqual(topic.contract.compares);
    expect(topic.comparison.every(({ current, proposed }) => current && proposed)).toBe(true);
    expect(topic.costs.map(({ item }) => item)).toEqual(topic.contract.costs);
    expect(content.overview.nextSteps).toEqual(['overview next_steps']);
    expect(written).toMatchObject({ failed: [], models: ['a-model'] });
  });

  it('leaves what the adviser wrote', async () => {
    const before = record();
    before.topics[0].recommendation = 'Keep the old policy.';
    before.topics[0].answers.why = 'My own answer';
    before.topics[0].comparison[1].current = 'R2,500,000';
    before.people[0].facts[0].value = '47';
    before.overview.summary = 'My own summary';
    const { content, asked } = await write(before);
    expect(content.topics[0]).toMatchObject({ recommendation: 'Keep the old policy.' });
    expect(content.topics[0].answers.why).toBe('My own answer');
    expect(content.topics[0].comparison[1]).toMatchObject({ current: 'R2,500,000' });
    expect(content.topics[0].comparison[1].proposed).not.toBe('');
    expect(content.overview.summary).toBe('My own summary');
    expect(content.people[0].facts[0].value).toBe('47');
    expect(JSON.parse(asked[0].user).already_written.recommendation).toBe('Keep the old policy.');
  });

  it('replaces a part only when asked to write it again, and never an answer', async () => {
    const before = record();
    before.topics[0].recommendation = 'Old text';
    before.topics[0].reasons = ['Old reason'];
    before.topics[0].answers.why = 'My own answer';
    before.topics[1].recommendation = 'Other topic';
    const { content, asked } = await write(before, { parts: [TOPIC], again: true });
    expect(asked).toHaveLength(1);
    expect(content.topics[0].recommendation).toBe(`${TOPIC} recommendation`);
    expect(content.topics[0].reasons).toEqual([`${TOPIC} reasons`]);
    expect(content.topics[0].answers.why).toBe('My own answer');
    expect(content.topics[1].recommendation).toBe('Other topic');
    expect(asked[0].user).not.toContain('Old text');
  });

  it('writes the summary and the next steps anew after a topic came or went', async () => {
    const { content: full } = await write(record());
    const before = { ...full, topics: full.topics.slice(1) };
    before.overview = {
      ...before.overview,
      ...{ summary: 'Replace the cover for R1,312', nextSteps: ['Sign at the insurer'] },
      request: 'My own words',
    };
    const { content, asked } = await write(before, { parts: ['summary'] });
    expect(asked).toHaveLength(1);
    expect(asked[0].user).not.toContain('Replace the cover');
    expect(asked[0].user).toContain('My own words');
    expect(content.overview).toEqual({
      ...before.overview,
      ...{ summary: 'overview summary', nextSteps: ['overview next_steps'] },
    });
    expect(content.topics).toEqual(before.topics);
  });

  it('keeps the old summary when a new one did not come', async () => {
    const before = record();
    before.overview.summary = 'My own summary';
    const { content, written } = await write(before, {
      parts: ['summary'],
      answer: () => {
        throw new Error('No answer');
      },
    });
    expect(written.failed).toEqual(['summary']);
    expect(content.overview.summary).toBe('My own summary');
  });

  it('asks nothing about a topic that is complete', async () => {
    const { content } = await write(record());
    const { asked } = await write(content);
    expect(asked.map(({ purpose }) => purpose)).toEqual(['overview']);
  });

  it('keeps the rest when one topic fails, and says which', async () => {
    const { written, content, onError } = await write(record(), {
      answer: (question) => {
        if (question.purpose === TOPIC) throw new Error('too slow');
        return fullAnswer(question);
      },
    });
    expect(written.failed).toEqual([TOPIC]);
    expect(onError).toHaveBeenCalledWith(TOPIC, expect.any(Error));
    expect(content.topics[0].recommendation).toBe('');
    expect(content.topics[1].recommendation).not.toBe('');
  });

  it('goes into what was saved meanwhile', async () => {
    const { written } = await write(record());
    const meanwhile = record();
    meanwhile.topics[0].need = 'Typed while it was writing';
    meanwhile.topics[0].comparison = meanwhile.topics[0].comparison.slice(1);
    meanwhile.topics.pop();
    const after = written.into(meanwhile);
    expect(after.topics).toHaveLength(1);
    expect(after.topics[0].need).toBe('Typed while it was writing');
    expect(after.topics[0].comparison).toHaveLength(meanwhile.topics[0].comparison.length);
  });

  it('takes "not stated" and nonsense for an empty text', async () => {
    const { content } = await write(record(), {
      answer: ({ purpose }) =>
        purpose === TOPIC
          ? { need: 'Not stated.', recommendation: 'Unknown', reasons: [' ', 4, '-'], terms: 'x' }
          : null,
    });
    expect(content.topics[0]).toMatchObject({
      need: '',
      recommendation: '',
      reasons: [],
      terms: [],
    });
    expect(content.overview.summary).toBe('');
  });
});

describe('what the assistant is told', () => {
  it('leaves them out of what the adviser typed anywhere in the record too', async () => {
    const typed = 'Cedar Example, ID 8001015009087, 082 123 4567, cedar@example.invalid';
    const line = { label: typed, value: typed };
    const base = record();
    const content = record({
      people: base.people.map((one) => ({
        ...one,
        facts: [line],
        products: [
          { type: typed, product: typed, number: 'OL-112233', value: typed, premium: typed },
        ],
      })),
      overview: {
        ...{ request: typed, summary: '', circumstances: typed, objectives: [typed] },
        ...{ riskProfile: typed, limits: typed, nextSteps: [typed] },
      },
      topics: base.topics.map((topic) => ({
        ...{ ...topic, need: typed, recommendation: typed, reasons: [typed], risks: [typed] },
        answers: { [topic.contract.questions[0].id]: typed },
        terms: [line],
        options: [{ name: typed, detail: typed, cost: typed, outcome: typed }],
        comparison: topic.comparison.map((row) => ({ ...row, current: typed })),
        costs: topic.costs.map((row) => ({ ...row, amount: typed })),
      })),
    });
    const { asked } = await write(content);
    expect(asked).toHaveLength(3);
    for (const { user } of asked) {
      expect(user).not.toMatch(/8001015009087|082 ?\d{3}|@|cedar\s+example|OL-112233/i);
      expect(user).toContain('Cedar, ID');
    }
  });

  it('leaves out surnames, identity and policy numbers and contact details', async () => {
    const { asked } = await write(
      record({ notes: 'Cedar Example, ID 8001015009087, call 082 123 4567' }),
    );
    for (const { user } of asked) {
      expect(user).not.toMatch(/8001015009087|082 ?\d{3}|@|cedar\s+example|OL-112233/i);
      expect(user).toContain('Cedar');
      expect(user).toContain('R1,312 a month');
    }
  });

  it('asks for each question, feature and cost by number, so none can be renamed', async () => {
    const { asked, content } = await write(record());
    const { questions, features, cost_items } = JSON.parse(asked[0].user);
    const { contract } = content.topics[0];
    expect(Object.values(questions)).toEqual(contract.questions.map(({ ask }) => ask));
    expect(Object.values(features)).toEqual(contract.compares);
    expect(Object.values(cost_items)).toEqual(contract.costs);
  });

  it('says that there are two readers when there are', async () => {
    const two = { people: [person(), person({ clientId: 'maple', firstName: 'Maple' })] };
    const { asked } = await write(record(two));
    expect(asked[0].system).toContain('for two people, Cedar and Maple');
    expect((await write(record())).asked[0].system).not.toContain('two people');
  });
});

describe('amounts for the adviser to check', () => {
  const answer =
    (recommendation: string, summary = '') =>
    (question: Question) =>
      question.purpose === TOPIC
        ? { recommendation }
        : question.purpose === 'overview'
          ? { summary }
          : {};

  it('names an amount that is in no source, once, where it stands', async () => {
    const { content } = await write(record(), {
      answer: answer('R4.4 million for R1,312, and R999 more', 'It costs R999 and R777'),
    });
    expect(content.toCheck).toEqual([
      { topicId: TOPIC, figure: 'R999' },
      { topicId: null, figure: 'R777' },
    ]);
  });

  it('asks again after the text is written again, and drops what is gone', async () => {
    const before = (await write(record(), { answer: answer('R999 and R888') })).content;
    const { content } = await write(before, {
      ...{ parts: [TOPIC], again: true },
      answer: answer('R999 and R555'),
    });
    expect(content.toCheck.map(({ figure }) => figure)).toEqual(['R999', 'R555']);
  });

  it('does not ask about an amount the adviser typed', async () => {
    const before = record();
    before.topics[0].need = 'Cover of R999';
    const { content } = await write(before, { answer: answer('We advise R999') });
    expect(content.toCheck).toEqual([]);
  });
});
