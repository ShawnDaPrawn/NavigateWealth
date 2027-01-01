// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  model: 'gpt-6.3-astra',
  callResponses: vi.fn(),
  createAskClaude: vi.fn(),
}));
vi.mock('../../server/ai-model-config.ts', () => ({
  callResponses: h.callResponses,
  parseJsonResponse: JSON.parse,
  resolvePreferredModel: async (names: string[], setting: string) =>
    setting === 'ADVICE_RECORDS_MODEL' ? h.model : names[0],
}));
vi.mock('../../wills/claude.ts', () => ({ createAskClaude: h.createAskClaude }));

const { ask, MODEL_PREFERENCES } = await import('../ask.ts');

const question = {
  ...{ purpose: 'gap-cover', system: 'How', user: 'What', within: 1000 },
  schema: { type: 'object' },
};

beforeEach(() => vi.clearAllMocks());

describe('the model behind a record', () => {
  it('is ChatGPT, held to the schema and to its time, with another model behind it', async () => {
    h.model = MODEL_PREFERENCES[0];
    h.callResponses.mockResolvedValue({ text: '{"need":"x"}', model: 'answered' });
    expect(await ask(question)).toEqual({ value: { need: 'x' }, model: 'answered' });
    expect(h.callResponses.mock.calls[0][0]).toMatchObject({
      ...{ model: MODEL_PREFERENCES[0], fallbackModel: MODEL_PREFERENCES[1] },
      jsonSchema: { name: 'gap-cover', schema: question.schema, strict: true },
      signal: expect.any(AbortSignal),
    });
    expect(h.createAskClaude).not.toHaveBeenCalled();
  });

  it('is Claude when that is set, with the same schema and the same answer', async () => {
    h.model = 'claude-some-model';
    const claude = vi.fn(async ({ read }: { read: (v: unknown) => unknown }) =>
      read({ need: 'x' }),
    );
    h.createAskClaude.mockReturnValue(claude);
    expect(await ask(question)).toEqual({ value: { need: 'x' }, model: 'claude-some-model' });
    expect(h.createAskClaude).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-some-model', effort: 'low' }),
    );
    expect(claude).toHaveBeenCalledWith(expect.objectContaining({ schema: question.schema }));
    expect(h.callResponses).not.toHaveBeenCalled();
  });
});
