import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  acceptsReasoningEffort,
  AiCallError,
  applyChatTokenLimit,
  callResponses,
  isResponsesOnlyModel,
  isSubqModel,
  SUBQ_REASONING_TOKEN_ALLOWANCE,
  resolveFeatureModel,
  resolvePreferredModel,
  resetAvailableModelsCache,
  OPENAI_PRIMARY_MODEL,
} from '../ai-model-config.ts';

describe('ai-model-config', () => {
  it('classifies GPT-5 / o-series as Responses-only and gpt-4o as not', () => {
    expect(isResponsesOnlyModel('gpt-5.4')).toBe(true);
    expect(isResponsesOnlyModel('gpt-5')).toBe(true);
    expect(isResponsesOnlyModel('o3-mini')).toBe(true);
    expect(isResponsesOnlyModel('gpt-4o')).toBe(false);
    expect(isResponsesOnlyModel('gpt-4o-mini')).toBe(false);
  });

  it('treats every generation after GPT-5 the same way', () => {
    // Live 2026-12-10: gpt-6.x answers 400 to `temperature`. Matching gpt-5
    // only sent it one, and every call fell back to gpt-4o.
    expect(isResponsesOnlyModel('gpt-6.2-sol')).toBe(true);
    expect(isResponsesOnlyModel('gpt-5.6-sol')).toBe(true);
    expect(isResponsesOnlyModel('gpt-10')).toBe(true);
    expect(isResponsesOnlyModel('gpt-4o')).toBe(false);
  });

  it('sends a reasoning effort only to models that take one', () => {
    expect(acceptsReasoningEffort('gpt-6.2-sol')).toBe(true);
    expect(acceptsReasoningEffort('gpt-5-mini')).toBe(true);
    expect(acceptsReasoningEffort('o3')).toBe(true);
    // Both refuse `reasoning.effort` outright.
    expect(acceptsReasoningEffort('gpt-4o')).toBe(false);
    expect(acceptsReasoningEffort('gpt-4.1')).toBe(false);
  });

  it('uses max_completion_tokens for Responses-only models on Chat Completions', () => {
    const body: Record<string, unknown> = { model: 'gpt-5.4' };
    applyChatTokenLimit(body, 'gpt-5.4', 1234);
    expect(body.max_completion_tokens).toBe(1234);
    expect(body.max_tokens).toBeUndefined();
  });

  it('uses max_tokens for legacy chat models', () => {
    const body: Record<string, unknown> = { model: 'gpt-4o' };
    applyChatTokenLimit(body, 'gpt-4o', 2000);
    expect(body.max_tokens).toBe(2000);
    expect(body.max_completion_tokens).toBeUndefined();
  });
});

describe('per-feature model override', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('falls back to the shared primary model when the feature var is unset', () => {
    // The property that makes this safe to add everywhere at once: a feature
    // nobody has configured behaves exactly as it did before the override
    // existed.
    vi.stubGlobal('Deno', { env: { get: () => undefined } });
    expect(resolveFeatureModel('OPENAI_SUMMARY_MODEL')).toBe(OPENAI_PRIMARY_MODEL);
  });

  it('returns the feature var when it is set', () => {
    vi.stubGlobal('Deno', {
      env: {
        get: (name: string) => (name === 'OPENAI_SUMMARY_MODEL' ? 'some-newer-model' : undefined),
      },
    });
    expect(resolveFeatureModel('OPENAI_SUMMARY_MODEL')).toBe('some-newer-model');
  });

  it("does not let one feature's var leak into another", () => {
    // The whole point is isolation: moving the summariser must not move policy
    // extraction, which reaches OpenAI with no model fallback.
    vi.stubGlobal('Deno', {
      env: {
        get: (name: string) => (name === 'OPENAI_SUMMARY_MODEL' ? 'some-newer-model' : undefined),
      },
    });
    expect(resolveFeatureModel('OPENAI_EXTRACTION_MODEL')).toBe(OPENAI_PRIMARY_MODEL);
  });

  it('ignores a blank or whitespace-only value', () => {
    // An operator clearing a secret in the dashboard can leave an empty string
    // behind; that must read as "unset", not as a model id of "".
    vi.stubGlobal('Deno', { env: { get: () => '   ' } });
    expect(resolveFeatureModel('OPENAI_SUMMARY_MODEL')).toBe(OPENAI_PRIMARY_MODEL);
  });
});

describe('account-verified model preferences', () => {
  /** Model ids the fake account serves. */
  let served: string[] = [];
  let fetchCalls = 0;
  let fetchImpl: () => Promise<unknown>;
  let lastInit: RequestInit | undefined;

  beforeEach(() => {
    resetAvailableModelsCache();
    served = [];
    fetchCalls = 0;
    fetchImpl = async () => ({
      ok: true,
      json: async () => ({ data: served.map((id) => ({ id })) }),
    });
    vi.stubGlobal('Deno', {
      env: { get: (n: string) => (n === 'OPENAI_API_KEY' ? 'k' : undefined) },
    });
    lastInit = undefined;
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      fetchCalls += 1;
      lastInit = init;
      return fetchImpl();
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetAvailableModelsCache();
  });

  it('picks the highest-ranked model the account actually serves', async () => {
    served = ['gpt-4o', 'gpt-4.1-mini', 'whisper-1'];

    await expect(resolvePreferredModel(['gpt-5-mini', 'gpt-4.1-mini'], 'X')).resolves.toBe(
      'gpt-4.1-mini',
    );
  });

  it('SKIPS a preferred model the account cannot serve, rather than requesting it', async () => {
    // The whole safety argument. `gpt-5.4` was a name someone believed in; the
    // account is the only thing that actually knows. A name that is not served
    // must be passed over silently, never sent.
    served = ['gpt-4o'];

    await expect(resolvePreferredModel(['a-model-that-never-existed'], 'X')).resolves.toBe(
      OPENAI_PRIMARY_MODEL,
    );
  });

  it('falls back to the shared default when the probe fails', async () => {
    // Fails OPEN: model selection is a nicety and must never be why a summary
    // does not get written.
    fetchImpl = async () => {
      throw new Error('network down');
    };

    await expect(resolvePreferredModel(['gpt-5-mini'], 'X')).resolves.toBe(OPENAI_PRIMARY_MODEL);
  });

  it('falls back when the account returns an empty list', async () => {
    served = [];

    await expect(resolvePreferredModel(['gpt-5-mini'], 'X')).resolves.toBe(OPENAI_PRIMARY_MODEL);
  });

  it('lets an explicit env var win outright, without probing at all', async () => {
    // An operator who names a model has decided. Probing to second-guess them
    // would make the setting untrustworthy — and would spend a request to do it.
    served = ['gpt-4o'];
    vi.stubGlobal('Deno', {
      env: {
        get: (n: string) =>
          n === 'OPENAI_SUMMARY_MODEL'
            ? 'operator-choice'
            : n === 'OPENAI_API_KEY'
              ? 'k'
              : undefined,
      },
    });

    await expect(resolvePreferredModel(['gpt-5-mini'], 'OPENAI_SUMMARY_MODEL')).resolves.toBe(
      'operator-choice',
    );
    expect(fetchCalls).toBe(0);
  });

  it('probes once and caches, so a 40-batch scan pays for it one time', async () => {
    served = ['gpt-4.1-mini'];

    await resolvePreferredModel(['gpt-4.1-mini'], 'X');
    await resolvePreferredModel(['gpt-4.1-mini'], 'X');
    await resolvePreferredModel(['gpt-4.1-mini'], 'X');

    expect(fetchCalls).toBe(1);
  });

  it('returns the shared default for an empty preference list', async () => {
    await expect(resolvePreferredModel([], 'X')).resolves.toBe(OPENAI_PRIMARY_MODEL);
    expect(fetchCalls).toBe(0);
  });

  // ── The failure paths. These are what a 40-batch scan actually hits. ──────

  it('caches a FAILED probe, so an outage costs one request and not forty', async () => {
    // The weekly scan calls generateSummaryDraft sequentially for up to 40
    // groups. Without a cached negative, one 429 becomes 40 doomed probes and
    // 40 lots of latency in front of work that was always going to fall back.
    fetchImpl = async () => ({ ok: false, status: 429, json: async () => ({}) });

    for (let i = 0; i < 5; i++) {
      await expect(resolvePreferredModel(['gpt-5-mini'], 'X')).resolves.toBe(OPENAI_PRIMARY_MODEL);
    }

    expect(fetchCalls).toBe(1);
  });

  it('caches a THROWN probe failure too', async () => {
    fetchImpl = async () => {
      throw new Error('network down');
    };

    await resolvePreferredModel(['gpt-5-mini'], 'X');
    await resolvePreferredModel(['gpt-5-mini'], 'X');

    expect(fetchCalls).toBe(1);
  });

  it('caches an empty model list as a failure rather than re-asking', async () => {
    served = [];

    await resolvePreferredModel(['gpt-5-mini'], 'X');
    await resolvePreferredModel(['gpt-5-mini'], 'X');

    expect(fetchCalls).toBe(1);
  });

  it('bounds the probe with an abort signal', async () => {
    // Without this, a connection that is accepted and then stalls never reaches
    // the catch — so the fail-open path never runs and the summary is blocked
    // behind an OPTIONAL discovery call until the invocation is killed.
    served = ['gpt-4o'];

    await resolvePreferredModel(['gpt-4o'], 'X');

    expect(lastInit?.signal).toBeInstanceOf(AbortSignal);
    expect(lastInit?.signal?.aborted).toBe(false);
  });

  it('gives up and falls back when the probe is aborted', async () => {
    fetchImpl = async () => {
      throw Object.assign(new Error('The signal has been aborted'), { name: 'AbortError' });
    };

    await expect(resolvePreferredModel(['gpt-5-mini'], 'X')).resolves.toBe(OPENAI_PRIMARY_MODEL);
  });
});

describe('SubQ provider', () => {
  /** Each request callResponses makes, in order. */
  let calls: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
  /** Answer per URL substring; first match wins. */
  let routes: Array<[string, () => unknown]> = [];
  let env: Record<string, string> = {};

  const chatOk = (content: string) => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] }),
    text: async () => '',
  });
  const httpError = (status: number) => ({
    ok: false,
    status,
    json: async () => ({}),
    text: async () => `error ${status}`,
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function setup() {
    calls = [];
    vi.stubGlobal('Deno', { env: { get: (n: string) => env[n] } });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({
        url,
        auth: String((init.headers as Record<string, string>).Authorization),
        body: JSON.parse(String(init.body)),
      });
      const route = routes.find(([fragment]) => url.includes(fragment));
      if (!route) throw new Error(`unexpected fetch ${url}`);
      return route[1]();
    });
  }

  const ask = (model: string) =>
    callResponses({
      model,
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
      maxOutputTokens: 500,
      temperature: 0.2,
      jsonSchema: { name: 'thing', schema: { type: 'object' } },
    });

  it('recognises SubQ ids and nothing else', () => {
    expect(isSubqModel('subq-savant-1.4')).toBe(true);
    expect(isSubqModel('SubQ-Savant-1.4')).toBe(true);
    expect(isSubqModel('gpt-4o')).toBe(false);
    expect(isSubqModel('gpt-5-subq')).toBe(false);
  });

  it('sends a SubQ model to SubQ Chat Completions with the SubQ key', async () => {
    env = { OPENAI_API_KEY: 'openai-key', SUBQ_API_KEY: 'subq-key' };
    routes = [['api.subq.ai', () => chatOk('{"ok":true}')]];
    setup();

    const result = await ask('subq-savant-1.4');

    expect(result).toMatchObject({ text: '{"ok":true}', model: 'subq-savant-1.4' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.subq.ai/v1/chat/completions');
    // The OpenAI key must never be sent to another provider.
    expect(calls[0].auth).toBe('Bearer subq-key');
    expect(calls[0].body).toMatchObject({
      model: 'subq-savant-1.4',
      max_tokens: 500 + SUBQ_REASONING_TOKEN_ALLOWANCE,
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'thing', schema: { type: 'object' }, strict: true },
      },
    });
  });

  it('never sends a temperature to SubQ, which rejects any value but 1', async () => {
    // Live API: 400 "Unsupported value: 'temperature' must be 1". With it in the
    // body every SubQ call failed over to OpenAI, so SubQ never answered.
    env = { OPENAI_API_KEY: 'openai-key', SUBQ_API_KEY: 'subq-key' };
    routes = [
      ['api.subq.ai', () => chatOk('x')],
      ['api.openai.com', () => chatOk('from openai')],
    ];
    setup();

    await ask('subq-savant-1.4');

    expect(calls[0].body).not.toHaveProperty('temperature');
  });

  it('still sends the temperature on the OpenAI fallback after SubQ fails', async () => {
    env = { OPENAI_API_KEY: 'openai-key', SUBQ_API_KEY: 'subq-key' };
    routes = [
      ['api.subq.ai', () => httpError(503)],
      ['api.openai.com', () => chatOk('from openai')],
    ];
    setup();

    await ask('subq-savant-1.4');

    // The OpenAI fallback gets the caller's cap as-is, without SubQ's allowance.
    expect(calls[1].body).toMatchObject({ model: 'gpt-4o', temperature: 0.2, max_tokens: 500 });
  });

  it('honours SUBQ_BASE_URL, with or without a trailing slash', async () => {
    env = {
      OPENAI_API_KEY: 'openai-key',
      SUBQ_API_KEY: 'subq-key',
      SUBQ_BASE_URL: 'https://subq.example/v2/',
    };
    routes = [['subq.example', () => chatOk('x')]];
    setup();

    await ask('subq-savant-1.4');

    expect(calls[0].url).toBe('https://subq.example/v2/chat/completions');
  });

  it('falls back to OpenAI when SubQ fails, and reports the model that answered', async () => {
    env = { OPENAI_API_KEY: 'openai-key', SUBQ_API_KEY: 'subq-key' };
    routes = [
      ['api.subq.ai', () => httpError(503)],
      ['api.openai.com/v1/chat/completions', () => chatOk('from openai')],
    ];
    setup();

    const result = await ask('subq-savant-1.4');

    expect(result).toMatchObject({ text: 'from openai', model: 'gpt-4o' });
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.subq.ai/v1/chat/completions',
      'https://api.openai.com/v1/chat/completions',
    ]);
    expect(calls[1].auth).toBe('Bearer openai-key');
  });

  it('falls back to OpenAI when SubQ answers with no content', async () => {
    env = { OPENAI_API_KEY: 'openai-key', SUBQ_API_KEY: 'subq-key' };
    routes = [
      ['api.subq.ai', () => chatOk('')],
      ['api.openai.com', () => chatOk('from openai')],
    ];
    setup();

    await expect(ask('subq-savant-1.4')).resolves.toMatchObject({ text: 'from openai' });
  });

  it('skips SubQ without a request when SUBQ_API_KEY is missing', async () => {
    // A feature switched to SubQ before the key is saved must keep working.
    env = { OPENAI_API_KEY: 'openai-key' };
    routes = [['api.openai.com', () => chatOk('from openai')]];
    setup();

    await expect(ask('subq-savant-1.4')).resolves.toMatchObject({ text: 'from openai' });
    expect(calls.every((c) => c.url.includes('api.openai.com'))).toBe(true);
  });

  it('files a failure under the OpenAI fallback model when both providers fail', async () => {
    env = { OPENAI_API_KEY: 'openai-key', SUBQ_API_KEY: 'subq-key' };
    routes = [
      ['api.subq.ai', () => httpError(500)],
      ['api.openai.com', () => httpError(500)],
    ];
    setup();

    const error = await ask('subq-savant-1.4').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiCallError);
    expect((error as AiCallError).model).toBe('gpt-4o');
  });

  it('never sends an OpenAI model to SubQ', async () => {
    env = { OPENAI_API_KEY: 'openai-key', SUBQ_API_KEY: 'subq-key' };
    routes = [
      [
        'api.openai.com/v1/responses',
        () => ({
          ok: true,
          status: 200,
          json: async () => ({ output_text: 'responses answer' }),
          text: async () => '',
        }),
      ],
    ];
    setup();

    await expect(ask('gpt-4o')).resolves.toMatchObject({ text: 'responses answer' });
    expect(calls.map((c) => c.url)).toEqual(['https://api.openai.com/v1/responses']);
  });
});

describe('Responses API request body', () => {
  let bodies: Array<{ url: string; body: Record<string, unknown> }> = [];

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stub(responsesOk: boolean) {
    bodies = [];
    vi.stubGlobal('Deno', { env: { get: (n: string) => ({ OPENAI_API_KEY: 'k' })[n] } });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      bodies.push({ url, body: JSON.parse(String(init.body)) });
      if (url.includes('/v1/responses') && responsesOk) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ output_text: '{}' }),
          text: async () => '',
        };
      }
      if (url.includes('/v1/responses')) {
        return { ok: false, status: 400, json: async () => ({}), text: async () => 'bad' };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '{}' } }] }),
        text: async () => '',
      };
    });
  }

  const ask = (model: string, fallbackModel?: string) =>
    callResponses({
      model,
      fallbackModel,
      messages: [{ role: 'user', content: 'hi' }],
      maxOutputTokens: 500,
      temperature: 0.2,
      reasoningEffort: 'low',
    });

  it('sends a GPT-6 model a reasoning effort and no temperature', async () => {
    stub(true);

    await expect(ask('gpt-6.2-sol')).resolves.toMatchObject({ model: 'gpt-6.2-sol' });

    expect(bodies).toHaveLength(1);
    expect(bodies[0].body).toMatchObject({
      model: 'gpt-6.2-sol',
      max_output_tokens: 500,
      reasoning: { effort: 'low' },
    });
    expect(bodies[0].body).not.toHaveProperty('temperature');
  });

  it('sends gpt-4o its temperature and no reasoning effort', async () => {
    stub(true);

    await ask('gpt-4o');

    expect(bodies[0].body).toMatchObject({ model: 'gpt-4o', temperature: 0.2 });
    expect(bodies[0].body).not.toHaveProperty('reasoning');
  });

  it('sends no temperature to a GPT-5+ fallback on Chat Completions', async () => {
    stub(false);

    await ask('gpt-6.2-sol', 'gpt-5-mini');

    expect(bodies[1].url).toContain('/v1/chat/completions');
    expect(bodies[1].body).toMatchObject({ model: 'gpt-5-mini', max_completion_tokens: 500 });
    expect(bodies[1].body).not.toHaveProperty('temperature');
  });
});
