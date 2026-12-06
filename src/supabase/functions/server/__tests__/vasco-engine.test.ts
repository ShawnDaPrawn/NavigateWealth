/**
 * vasco-engine.ts — the conversation loop every Vasco surface runs on.
 *
 * OpenAI is the only thing stubbed. What is tested is the contract between
 * the engine and it: what a request carries, how a tool round is fed back,
 * where the loop stops, and what the browser is told at each step.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const models = vi.hoisted(() => ({
  key: 'test-key' as string | undefined,
  preferred: 'gpt-6.2-sol',
}));

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../ai-model-config.ts', () => ({
  OPENAI_FALLBACK_MODEL: 'gpt-4o',
  getOpenAIKey: () => {
    if (!models.key) throw new Error('OPENAI_API_KEY not configured on server');
    return models.key;
  },
  resolvePreferredModel: vi.fn(async () => models.preferred),
}));

import {
  failedRound,
  installResponsesApi,
  readEvents,
  refusedRound,
  textRound,
  toolRound,
} from './helpers/responses-api.ts';
import {
  MAX_TOOL_OUTPUT_CHARS,
  MAX_TOOL_ROUNDS,
  VascoEngineError,
  collectVascoTurn,
  isReasoningModel,
  openVascoTurn,
  vascoSseStream,
  type VascoTool,
  type VascoTurnRequest,
} from '../vasco-engine.ts';

const api = installResponsesApi();

const lookup = (run: VascoTool['run'] = async () => ({ lifeCover: 1_500_000 })): VascoTool => ({
  name: 'get_my_record',
  description: 'Reads the record.',
  parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
  status: 'Reading your record',
  label: 'Record',
  run,
});

const request = (overrides: Partial<VascoTurnRequest> = {}): VascoTurnRequest => ({
  surface: 'portal',
  instructions: 'Be Vasco.',
  messages: [{ role: 'user', content: 'How much life cover do I have?' }],
  model: { preferences: ['gpt-6.2-sol'], envVar: 'OPENAI_VASCO_PORTAL_MODEL', effort: 'low' },
  maxOutputTokens: 1000,
  ...overrides,
});

beforeEach(() => {
  api.reset();
  models.key = 'test-key';
  models.preferred = 'gpt-6.2-sol';
});

describe('a plain answer', () => {
  it('posts a stateless, streaming request and returns the text', async () => {
    api.queue(textRound(['Your life cover ', 'is R1 500 000.'], { input: 120, output: 30 }));

    const result = await collectVascoTurn(await openVascoTurn(request({ safetyIdentifier: 'u1' })));

    expect(result).toEqual({
      text: 'Your life cover is R1 500 000.',
      model: 'gpt-6.2-sol',
      toolsUsed: [],
      inputTokens: 120,
      outputTokens: 30,
    });
    const [body] = api.bodies();
    expect(body).toMatchObject({
      model: 'gpt-6.2-sol',
      instructions: 'Be Vasco.',
      stream: true,
      // A client's finances are in these requests: OpenAI is not asked to keep them.
      store: false,
      safety_identifier: 'u1',
      reasoning: { effort: 'low' },
      include: ['reasoning.encrypted_content'],
    });
    expect(body.input).toEqual([{ role: 'user', content: 'How much life cover do I have?' }]);
    // Reasoning counts against the cap, so a reasoning model gets headroom.
    expect(body.max_output_tokens).toBeGreaterThan(1000);
    expect(body.tools).toBeUndefined();
  });

  it('sends no reasoning settings to a model that rejects them', async () => {
    models.preferred = 'gpt-4o';
    api.queue(textRound('Hello.'));

    await collectVascoTurn(await openVascoTurn(request()));

    const [body] = api.bodies();
    expect(body.reasoning).toBeUndefined();
    expect(body.include).toBeUndefined();
    expect(body.max_output_tokens).toBe(1000);
  });

  it('knows which models reason', () => {
    expect(isReasoningModel('gpt-6.2-sol')).toBe(true);
    expect(isReasoningModel('gpt-5.4')).toBe(true);
    expect(isReasoningModel('o3')).toBe(true);
    expect(isReasoningModel('gpt-4o')).toBe(false);
    expect(isReasoningModel('gpt-4.1')).toBe(false);
  });
});

describe('looking something up', () => {
  it('runs the tool, feeds the result back with the model’s own items, and answers', async () => {
    const run = vi.fn(async () => ({ lifeCover: 1_500_000 }));
    api.queue(
      toolRound([{ name: 'get_my_record', args: { sections: ['policies'] }, callId: 'c1' }]),
      textRound('You have R1 500 000 of life cover.'),
    );

    const turn = await openVascoTurn(request({ tools: [lookup(run)] }));
    const events = [];
    for await (const event of turn.events()) events.push(event);

    expect(run).toHaveBeenCalledWith({ sections: ['policies'] });
    expect(events[0]).toEqual({ type: 'status', label: 'Reading your record' });
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      result: { text: 'You have R1 500 000 of life cover.', toolsUsed: ['get_my_record'] },
    });

    const [first, second] = api.bodies();
    expect(first.tools).toEqual([
      expect.objectContaining({ type: 'function', name: 'get_my_record', strict: true }),
    ]);
    // Stateless: the second request replays the reasoning and the call, then the output.
    expect(second.input.map((item) => item.type ?? item.role)).toEqual([
      'user',
      'reasoning',
      'function_call',
      'function_call_output',
    ]);
    expect(second.input.at(-1)).toEqual({
      type: 'function_call_output',
      call_id: 'c1',
      output: JSON.stringify({ lifeCover: 1_500_000 }),
    });
  });

  it('tells the model a lookup failed without telling it why', async () => {
    api.queue(
      toolRound([{ name: 'get_my_record', args: {} }]),
      textRound('I could not load that just now.'),
    );
    const failing = lookup(async () => {
      throw new Error('relation "kv_store" does not exist');
    });

    await collectVascoTurn(await openVascoTurn(request({ tools: [failing] })));

    const output = String(api.bodies()[1].input.at(-1)!.output);
    expect(output).toContain('could not be loaded');
    expect(output).not.toContain('kv_store');
  });

  it('answers an unknown tool and unreadable arguments with an error, not a crash', async () => {
    api.queue(
      new Response(
        [
          `data: ${JSON.stringify({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'a', name: 'nope', arguments: '{}' } })}\n\n`,
          `data: ${JSON.stringify({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'b', name: 'get_my_record', arguments: '{not json' } })}\n\n`,
          `data: ${JSON.stringify({ type: 'response.completed', response: {} })}\n\n`,
        ].join(''),
        { status: 200 },
      ),
      textRound('Done.'),
    );

    await collectVascoTurn(await openVascoTurn(request({ tools: [lookup()] })));

    const outputs = api
      .bodies()[1]
      .input.filter((item) => item.type === 'function_call_output')
      .map((item) => String(item.output));
    expect(outputs[0]).toContain('no tool called nope');
    expect(outputs[1]).toContain('not valid JSON');
  });

  it('cuts an oversized result and says so', async () => {
    api.queue(toolRound([{ name: 'get_my_record', args: {} }]), textRound('Ok.'));
    const huge = lookup(async () => 'x'.repeat(MAX_TOOL_OUTPUT_CHARS + 500));

    await collectVascoTurn(await openVascoTurn(request({ tools: [huge] })));

    const output = String(api.bodies()[1].input.at(-1)!.output);
    expect(output.length).toBeLessThan(MAX_TOOL_OUTPUT_CHARS + 300);
    expect(output).toContain('Result cut');
  });

  it('stops looking things up after the round limit and forces an answer', async () => {
    const rounds = Array.from({ length: MAX_TOOL_ROUNDS }, () =>
      toolRound([{ name: 'get_my_record', args: {} }]),
    );
    api.queue(...rounds, textRound('Here is what I found.'));

    const result = await collectVascoTurn(await openVascoTurn(request({ tools: [lookup()] })));

    expect(result.text).toBe('Here is what I found.');
    const bodies = api.bodies();
    expect(bodies).toHaveLength(MAX_TOOL_ROUNDS + 1);
    // Only the last request forbids another lookup.
    expect(bodies.slice(0, -1).every((body) => body.tool_choice === undefined)).toBe(true);
    expect(bodies.at(-1)!.tool_choice).toBe('none');
  });
});

describe('when the model cannot be reached', () => {
  it('retries once on the fallback model', async () => {
    api.queue(refusedRound(404, 'model not found'), textRound('Hello from the fallback.'));

    const turn = await openVascoTurn(request());

    expect(turn.model).toBe('gpt-4o');
    expect((await collectVascoTurn(turn)).model).toBe('gpt-4o');
    expect(api.bodies().map((body) => body.model)).toEqual(['gpt-6.2-sol', 'gpt-4o']);
  });

  it('does not try the same model twice when the preferred one is the fallback', async () => {
    models.preferred = 'gpt-4o';
    api.queue(refusedRound(500));

    await expect(openVascoTurn(request())).rejects.toMatchObject({ status: 503 });
    expect(api.bodies()).toHaveLength(1);
  });

  it('reports a rate limit as busy, and anything else as unavailable', async () => {
    api.queue(refusedRound(429), refusedRound(429));
    const busy = await openVascoTurn(request()).catch((error) => error);
    expect(busy).toBeInstanceOf(VascoEngineError);
    expect(busy.status).toBe(429);

    api.queue(refusedRound(500), refusedRound(500));
    const down = await openVascoTurn(request()).catch((error) => error);
    expect(down.status).toBe(503);
    // The provider's own words never reach the person.
    expect(down.message).not.toContain('refused');
  });

  it('survives a network failure on the first model', async () => {
    api.fetchMock.mockRejectedValueOnce(new Error('socket hang up'));
    api.queue(textRound('Recovered.'));

    expect((await collectVascoTurn(await openVascoTurn(request()))).text).toBe('Recovered.');
  });

  it('says so when no key is configured, without calling anything', async () => {
    models.key = undefined;

    await expect(openVascoTurn(request())).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining('key is missing'),
    });
    expect(api.fetchMock).not.toHaveBeenCalled();
  });
});

describe('the browser stream', () => {
  it('emits status, chunks and a done event carrying what onDone returned', async () => {
    api.queue(toolRound([{ name: 'get_my_record', args: {} }]), textRound(['One ', 'two.']));
    const onDone = vi.fn(async () => ({ sessionId: 's-1' }));

    const turn = await openVascoTurn(request({ tools: [lookup()] }));
    const events = await readEvents(vascoSseStream(turn, { onDone }));

    expect(events).toEqual([
      { type: 'status', label: 'Reading your record' },
      { type: 'chunk', content: 'One ' },
      { type: 'chunk', content: 'two.' },
      { type: 'done', citations: [], artifacts: [], sessionId: 's-1' },
    ]);
    expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ text: 'One two.' }));
  });

  it('still finishes when recording the turn fails: the answer was already read', async () => {
    api.queue(textRound('Answer.'));
    const turn = await openVascoTurn(request());

    const events = await readEvents(
      vascoSseStream(turn, {
        onDone: async () => {
          throw new Error('kv down');
        },
      }),
    );

    expect(events.at(-1)).toEqual({ type: 'done', citations: [], artifacts: [] });
  });

  it('reports an interruption as an error event', async () => {
    api.queue(failedRound('boom'));
    const turn = await openVascoTurn(request());

    const events = await readEvents(vascoSseStream(turn));

    expect(events).toEqual([{ type: 'error', message: expect.stringContaining('interrupted') }]);
  });

  it('reports a refused follow-up request as an error event', async () => {
    api.queue(toolRound([{ name: 'get_my_record', args: {} }]), refusedRound(500));
    const turn = await openVascoTurn(request({ tools: [lookup()] }));

    const events = await readEvents(vascoSseStream(turn));

    expect(events.at(-1)).toMatchObject({ type: 'error' });
  });
});
