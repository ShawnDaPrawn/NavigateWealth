/**
 * The one place the will builder calls Claude. The Records of Advice function
 * uses it too, when a Claude model is set for it (`advice-records/ask.ts`).
 *
 * Everything a model is asked comes through `AskClaude`: a fixed system
 * prompt, a user message built from drafting tasks (tokens, never a client's
 * details: GUIDELINES §24.2), and a JSON schema the answer is held to. The
 * caller gets the parsed answer or an error that says why there is none. It
 * never gets prose to search for a will in, and it never sees the SDK: every
 * way a request can fail leaves here as one of the two errors below.
 *
 * THE MODEL (GUIDELINES §24.1)
 * The model id is set here and nowhere else in the will builder, and
 * `WILLS_CLAUDE_MODEL` overrides it without a deploy. The main function's
 * `ai-model-config.ts` holds the OpenAI and SubQ models; the Anthropic one
 * lives with the only function that uses it, because that file ships in the
 * main function, which has no room to grow (docs/STATUS.md). A model id the
 * account cannot serve fails the first request with a 404, which the route
 * reports as `AI_MODEL_UNAVAILABLE` and records; it cannot fail silently.
 *
 * THE KEY
 * `ANTHROPIC_API_KEY` is an Edge Function secret, set by an operator in the
 * Supabase dashboard. Without it nothing is sent anywhere and the caller gets
 * a `ClaudeRequestError` that says `not_configured`.
 */
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0';

export const WILLS_MODEL_DEFAULT = 'claude-opus-5-5';

/**
 * If the model declines a request on policy grounds, the API runs it again on
 * the model's default substitute inside the same call, so a false alarm on a
 * clause about, say, a firearm does not strand a client's will.
 */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** Room for the model's thinking and a long will's clauses. */
const MAX_TOKENS = 16000;

/** The longest one request is given, retries included, however long the caller allows. */
export const REQUEST_TIMEOUT_MS = 100_000;

/** A request with less time left than this is not started. */
const SHORTEST_USEFUL_MS = 5_000;

export type ClaudeRequestProblem =
  /** No key, or a key the provider rejects. An operator has to act. */
  | 'not_configured'
  /** The provider does not serve the configured model to this account. */
  | 'model_unavailable'
  /** Rate limited or overloaded. Worth trying again shortly. */
  | 'busy'
  /** The request, or the time the caller allowed for all of them, ran out. */
  | 'too_slow'
  /** Anything else between here and the provider. */
  | 'unavailable';

/** No answer came back. */
export class ClaudeRequestError extends Error {
  constructor(
    public readonly problem: ClaudeRequestProblem,
    detail: string,
  ) {
    super(`Claude could not be asked (${problem}): ${detail}`);
    this.name = 'ClaudeRequestError';
  }
}

export type ClaudeAnswerProblem = 'declined' | 'cut_off' | 'not_json' | 'wrong_shape';

/** The model answered, but not with something the caller can use. */
export class ClaudeAnswerError extends Error {
  constructor(
    public readonly problem: ClaudeAnswerProblem,
    detail: string,
  ) {
    super(`Claude's answer could not be used (${problem}): ${detail}`);
    this.name = 'ClaudeAnswerError';
  }
}

export interface JsonQuestion<T> {
  /** Which step this is, for the log line: draft, redraft or review. */
  purpose: string;
  system: string;
  user: string;
  /** The JSON schema the API holds the answer to. */
  schema: Record<string, unknown>;
  /** Reads the parsed JSON into `T`, and throws if it is some other shape. */
  read: (value: unknown) => T;
}

export type AskClaude = <T>(question: JsonQuestion<T>) => Promise<T>;

/** Makes the `ask` one HTTP request uses, given when its work must be finished. */
export type AskFor = (finishBy: number) => AskClaude;

/** The part of the SDK client this module uses, so a test can stand in for it. */
export interface ClaudeMessages {
  create: Anthropic['beta']['messages']['create'];
}

export interface AskClaudeOptions {
  /** Defaults to a client made from `ANTHROPIC_API_KEY`, on first use. */
  messages?: ClaudeMessages;
  model?: string;
  /** How hard the model thinks first. A will is read by a court, so it is high by default. */
  effort?: 'low' | 'medium' | 'high';
  /** Whose request it is, in the log. */
  logTag?: string;
  /**
   * When every request made through this `ask` must be finished, as a time in
   * milliseconds. A draft is several requests inside one HTTP request that the
   * platform will cut off; this stops the work first, with an answer.
   */
  finishBy?: number;
  now?: () => number;
}

function env(name: string): string | undefined {
  return Deno.env.get(name)?.trim() || undefined;
}

export function willsModel(): string {
  return env('WILLS_CLAUDE_MODEL') ?? WILLS_MODEL_DEFAULT;
}

function clientFromEnvironment(): ClaudeMessages {
  const apiKey = env('ANTHROPIC_API_KEY');
  if (!apiKey) throw new ClaudeRequestError('not_configured', 'ANTHROPIC_API_KEY is not set');
  // One retry, by the SDK, for a dropped connection or a 5xx. The deadline in
  // `createAskClaude` ends the request whichever attempt it is on.
  return new Anthropic({ apiKey, maxRetries: 1 }).beta.messages;
}

/**
 * The provider's error text can carry request ids and hints about the key, so
 * it goes to the log from here and no further.
 */
function requestError(error: unknown): ClaudeRequestError {
  if (error instanceof ClaudeRequestError) return error;
  const detail = error instanceof Error ? error.message : String(error);
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  ) {
    return new ClaudeRequestError('not_configured', detail);
  }
  if (error instanceof Anthropic.NotFoundError) {
    return new ClaudeRequestError('model_unavailable', detail);
  }
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.OverloadedError) {
    return new ClaudeRequestError('busy', detail);
  }
  // An abort is always the deadline below: nothing else holds the signal.
  if (
    error instanceof Anthropic.APIConnectionTimeoutError ||
    error instanceof Anthropic.APIUserAbortError
  ) {
    return new ClaudeRequestError('too_slow', detail);
  }
  return new ClaudeRequestError('unavailable', detail);
}

export function createAskClaude(options: AskClaudeOptions = {}): AskClaude {
  let messages = options.messages;
  const now = options.now ?? Date.now;
  const tag = options.logTag ?? '[WILLS]';

  return async <T>(question: JsonQuestion<T>): Promise<T> => {
    const timeout =
      options.finishBy === undefined
        ? REQUEST_TIMEOUT_MS
        : Math.min(REQUEST_TIMEOUT_MS, options.finishBy - now());
    if (timeout < SHORTEST_USEFUL_MS) {
      throw new ClaudeRequestError('too_slow', `no time left for the ${question.purpose} request`);
    }

    // The SDK's `timeout` is for one attempt, and it tries a request that
    // timed out again with the same allowance. The signal is what holds the
    // whole operation, retries and the wait between them included, to the
    // time the caller gave: the SDK does not retry past an abort.
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), timeout);

    let response;
    try {
      messages ??= clientFromEnvironment();
      response = await messages.create(
        {
          model: options.model ?? willsModel(),
          max_tokens: MAX_TOKENS,
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
          thinking: { type: 'adaptive' },
          output_config: {
            // The default on this model is medium.
            effort: options.effort ?? 'high',
            format: { type: 'json_schema', schema: question.schema },
          },
          // The prompt is the same for every will, so it is cached between the
          // draft, the redraft and the next client's draft.
          system: [{ type: 'text', text: question.system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: question.user }],
        },
        { timeout, signal: deadline.signal },
      );
    } catch (error: unknown) {
      const failure = requestError(error);
      console.error(`${tag} claude ${question.purpose}: ${failure.message}`);
      throw failure;
    } finally {
      clearTimeout(timer);
    }

    console.log(
      `${tag} claude ${question.purpose}: model=${response.model} stop=${response.stop_reason} ` +
        `in=${response.usage.input_tokens} out=${response.usage.output_tokens}`,
    );

    // Read the reason it stopped before reading what it wrote: a declined or
    // truncated answer can still carry text.
    if (response.stop_reason === 'refusal') {
      throw new ClaudeAnswerError('declined', response.stop_details?.category ?? 'no category');
    }
    if (response.stop_reason !== 'end_turn') {
      throw new ClaudeAnswerError('cut_off', `stopped with ${response.stop_reason}`);
    }

    const text = response.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('');
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new ClaudeAnswerError('not_json', `${text.length} characters that do not parse`);
    }
    try {
      return question.read(value);
    } catch (error: unknown) {
      throw new ClaudeAnswerError(
        'wrong_shape',
        error instanceof Error ? error.message : 'unknown',
      );
    }
  };
}
