/**
 * The one place the will builder calls Claude: what a request carries, and
 * what becomes of every way it can go wrong.
 *
 * The SDK's client is replaced; its error classes are the real ones.
 *
 * Run: npx vitest run src/supabase/functions/wills
 */
import Anthropic from '@anthropic-ai/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ClaudeAnswerError,
  ClaudeRequestError,
  createAskClaude,
  REQUEST_TIMEOUT_MS,
  WILLS_MODEL_DEFAULT,
  type ClaudeMessages,
  type JsonQuestion,
} from '../claude';

const denoEnv = new Map<string, string>();

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: (key: string) => denoEnv.get(key) } });
});

beforeEach(() => {
  denoEnv.clear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const question: JsonQuestion<{ answer: string }> = {
  purpose: 'draft',
  system: 'The fixed prompt.',
  user: 'Draft item residue.',
  schema: { type: 'object' },
  read: (value) => {
    const answer = (value as { answer?: unknown }).answer;
    if (typeof answer !== 'string') throw new Error('answer is not a string');
    return { answer };
  },
};

function reply(overrides: Record<string, unknown> = {}) {
  return {
    model: WILLS_MODEL_DEFAULT,
    stop_reason: 'end_turn',
    stop_details: null,
    usage: { input_tokens: 10, output_tokens: 5 },
    content: [
      { type: 'thinking', thinking: '' },
      { type: 'text', text: '{"answer":"yes"}' },
    ],
    ...overrides,
  };
}

function client(result: () => unknown) {
  const create = vi.fn(async () => result());
  return { create, messages: { create } as unknown as ClaudeMessages };
}

const providerError = (status: number) =>
  Anthropic.APIError.generate(
    status,
    { type: 'error', error: { type: 'some_error', message: 'sk-ant-secret req_123' } },
    undefined,
    new Headers(),
  );

describe('what a request carries', () => {
  it('asks for JSON to the schema, with the prompt cached and the fallback on', async () => {
    const { create, messages } = client(() => reply());

    const answer = await createAskClaude({ messages })(question);

    expect(answer).toEqual({ answer: 'yes' });
    expect(create).toHaveBeenCalledTimes(1);
    const [body, options] = create.mock.calls[0] as unknown as [Record<string, unknown>, unknown];
    expect(body).toMatchObject({
      model: WILLS_MODEL_DEFAULT,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high', format: { type: 'json_schema', schema: question.schema } },
      system: [{ type: 'text', text: question.system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: question.user }],
    });
    expect(body.max_tokens).toBeGreaterThan(4000);
    expect(options).toMatchObject({ timeout: REQUEST_TIMEOUT_MS });
  });

  it('takes the model from WILLS_CLAUDE_MODEL when an operator has set one', async () => {
    denoEnv.set('WILLS_CLAUDE_MODEL', ' some-other-model ');
    const { create, messages } = client(() => reply());

    await createAskClaude({ messages })(question);

    expect(create.mock.calls[0]).toMatchObject([{ model: 'some-other-model' }, {}]);
  });

  it('sends nothing anywhere without a key', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch');

    await expect(createAskClaude()(question)).rejects.toMatchObject({
      name: 'ClaudeRequestError',
      problem: 'not_configured',
    });
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe('the time a draft is allowed', () => {
  it('gives a request only the time that is left', async () => {
    const { create, messages } = client(() => reply());

    await createAskClaude({ messages, finishBy: 40_000, now: () => 10_000 })(question);

    expect(create.mock.calls[0]).toMatchObject([{}, { timeout: 30_000 }]);
  });

  it('stops the whole request at the deadline, retries included', async () => {
    // The SDK applies its timeout to each attempt and tries a timed-out
    // request again, so the timeout alone lets a request run past the
    // deadline. The signal is what ends it: the SDK never retries past one.
    vi.useFakeTimers();
    try {
      const create = vi.fn(
        (_body: unknown, options: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            options.signal.addEventListener('abort', () =>
              reject(new Anthropic.APIUserAbortError()),
            );
          }),
      );
      const messages = { create } as unknown as ClaudeMessages;
      const ask = createAskClaude({ messages, finishBy: Date.now() + 30_000 });

      const failure = ask(question).catch((error) => error);
      await vi.advanceTimersByTimeAsync(29_999);
      expect(create.mock.calls[0][1].signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(create.mock.calls[0][1].signal.aborted).toBe(true);
      expect(await failure).toMatchObject({ name: 'ClaudeRequestError', problem: 'too_slow' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves no timer running once a request has been answered', async () => {
    vi.useFakeTimers();
    try {
      const { create, messages } = client(() => reply());

      await createAskClaude({ messages })(question);

      const [, options] = create.mock.calls[0] as unknown as [unknown, { signal: AbortSignal }];
      expect(options.signal.aborted).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not start a request it has no time for', async () => {
    const { create, messages } = client(() => reply());
    const ask = createAskClaude({ messages, finishBy: 12_000, now: () => 10_000 });

    await expect(ask(question)).rejects.toMatchObject({ problem: 'too_slow' });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('an answer that cannot be used', () => {
  it.each([
    ['declined', reply({ stop_reason: 'refusal', stop_details: { category: 'cyber' } })],
    ['cut_off', reply({ stop_reason: 'max_tokens' })],
    ['cut_off', reply({ stop_reason: 'pause_turn' })],
    ['not_json', reply({ content: [{ type: 'text', text: 'Here is the will: {' }] })],
    ['wrong_shape', reply({ content: [{ type: 'text', text: '{"answer":7}' }] })],
  ])('is reported as %s', async (problem, response) => {
    const { messages } = client(() => response);

    const failure = await createAskClaude({ messages })(question).catch((error) => error);

    expect(failure).toBeInstanceOf(ClaudeAnswerError);
    expect(failure.problem).toBe(problem);
  });

  it('reads why the model stopped before it reads what the model wrote', async () => {
    // A declined answer can still carry text that parses.
    const { messages } = client(() => reply({ stop_reason: 'refusal' }));

    await expect(createAskClaude({ messages })(question)).rejects.toMatchObject({
      problem: 'declined',
    });
  });
});

describe('a request that gets no answer', () => {
  it.each([
    ['not_configured', () => providerError(401)],
    ['not_configured', () => providerError(403)],
    ['model_unavailable', () => providerError(404)],
    ['busy', () => providerError(429)],
    ['busy', () => providerError(529)],
    ['too_slow', () => new Anthropic.APIConnectionTimeoutError()],
    ['too_slow', () => new Anthropic.APIUserAbortError()],
    ['unavailable', () => providerError(500)],
    ['unavailable', () => new Anthropic.APIConnectionError({ message: 'socket hang up' })],
    ['unavailable', () => new TypeError('fetch failed')],
  ])('is reported as %s', async (problem, make) => {
    const { messages } = client(() => {
      throw make();
    });

    const failure = await createAskClaude({ messages })(question).catch((error) => error);

    expect(failure).toBeInstanceOf(ClaudeRequestError);
    expect(failure.problem).toBe(problem);
  });
});
