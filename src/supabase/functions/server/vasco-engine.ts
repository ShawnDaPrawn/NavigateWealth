/**
 * Vasco engine — one conversation loop for every Vasco surface.
 *
 * Before this file there were three chat backends (the public website, the
 * client portal and the admin panel). Each built one large prompt, posted it
 * to Chat Completions on `gpt-4o`, and returned whatever came back. None could
 * look anything up: every fact Vasco might need had to be pasted into the
 * prompt in advance, so the portal sent a client's whole record with every
 * message and the admin assistant guessed which data a question needed from a
 * keyword match.
 *
 * This engine replaces that with the Responses API and tool calling. Vasco is
 * given a short brief and a set of tools, decides what it needs to read, reads
 * it, and then answers. The same loop serves all three surfaces; what differs
 * between them is the brief and the tools they are handed (`vasco-surfaces.ts`).
 *
 * THE MODEL IS NOT NAMED HERE
 * ---------------------------
 * Each surface carries a ranked preference list. `resolvePreferredModel` asks
 * the account which of them it serves and picks the first, so the newest model
 * the key can use is adopted without a code change and a name the account does
 * not serve is skipped rather than becoming an outage (see ai-model-config.ts
 * for the history behind that rule). If the chosen model still fails, the
 * turn is retried once on `OPENAI_FALLBACK_MODEL`.
 *
 * STATELESS ON PURPOSE
 * --------------------
 * Requests go out with `store: false`. Portal and team turns carry a client's
 * financial record, and nothing here needs OpenAI to keep a copy of it. The
 * cost is that a tool round has to send the model's own output items back
 * (reasoning included, encrypted), which is what `include` asks for.
 */

import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { OPENAI_FALLBACK_MODEL, getOpenAIKey, resolvePreferredModel } from './ai-model-config.ts';

const log = createModuleLogger('vasco-engine');

const RESPONSES_URL = 'https://api.openai.com/v1/responses';

// ============================================================================
// TYPES
// ============================================================================

export type VascoSurface = 'public' | 'portal' | 'team';

export interface VascoMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** Something Vasco can look up while answering. */
export interface VascoTool {
  /** Function name the model calls. Letters, digits and underscores. */
  name: string;
  /** What it returns and when to use it. Written for the model. */
  description: string;
  /** JSON Schema for the arguments (strict: every property required). */
  parameters: Record<string, unknown>;
  /** Shown to the person while it runs, e.g. "Reading your policies". */
  status: string;
  /** What this lookup is called in AI Management, e.g. "Client records". */
  label: string;
  run: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface VascoModelChoice {
  /** Ranked, newest first. Names the account does not serve are skipped. */
  preferences: readonly string[];
  /** Secret that pins this surface to one model, bypassing the ranking. */
  envVar: string;
  /** How hard a reasoning model thinks before answering. */
  effort: 'low' | 'medium' | 'high';
}

export interface VascoTurnRequest {
  surface: VascoSurface;
  instructions: string;
  messages: VascoMessage[];
  tools?: VascoTool[];
  model: VascoModelChoice;
  /** Cap on the visible answer. Reasoning models get headroom on top. */
  maxOutputTokens: number;
  safetyIdentifier?: string;
}

export interface VascoTurnResult {
  text: string;
  /** The model that actually answered. */
  model: string;
  /** Names of the tools Vasco used, in order, without duplicates. */
  toolsUsed: string[];
  inputTokens: number;
  outputTokens: number;
}

export type VascoEvent =
  | { type: 'text'; delta: string }
  | { type: 'status'; label: string }
  | { type: 'done'; result: VascoTurnResult };

/** A turn whose first request has been accepted by the model. */
export interface VascoTurn {
  model: string;
  events: () => AsyncGenerator<VascoEvent>;
}

/** A turn that could not start. `status` is what the route should answer. */
export class VascoEngineError extends Error {
  constructor(
    message: string,
    readonly status: 429 | 502 | 503,
  ) {
    super(message);
    this.name = 'VascoEngineError';
  }
}

// ============================================================================
// LIMITS
// ============================================================================

/** Tool rounds per turn. The round after the last one must answer in text. */
export const MAX_TOOL_ROUNDS = 4;

/** One tool result, serialised. Larger results are cut with a note. */
export const MAX_TOOL_OUTPUT_CHARS = 48_000;

/** A tool that has not answered by now is reported to the model as failed. */
const TOOL_TIMEOUT_MS = 20_000;

/**
 * Reasoning tokens count against `max_output_tokens`. Without headroom a model
 * that thinks first can spend the whole allowance before writing a word.
 */
const REASONING_HEADROOM_TOKENS = 3_000;

/** GPT-5 and later, and the o-series, take `reasoning`; gpt-4o rejects it. */
export function isReasoningModel(model: string): boolean {
  return /^(gpt-[5-9]|o\d)/i.test(model);
}

// ============================================================================
// REQUEST BUILDING
// ============================================================================

type InputItem = Record<string, unknown>;

function toolDefinitions(tools: VascoTool[]): Array<Record<string, unknown>> {
  return tools.map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    strict: true,
  }));
}

function buildBody(
  request: VascoTurnRequest,
  model: string,
  input: InputItem[],
  allowTools: boolean,
): Record<string, unknown> {
  const reasoning = isReasoningModel(model);
  const body: Record<string, unknown> = {
    model,
    instructions: request.instructions,
    input,
    stream: true,
    store: false,
    max_output_tokens: request.maxOutputTokens + (reasoning ? REASONING_HEADROOM_TOKENS : 0),
  };
  if (reasoning) {
    body.reasoning = { effort: request.model.effort };
    body.include = ['reasoning.encrypted_content'];
  }
  const tools = request.tools ?? [];
  if (tools.length > 0) {
    body.tools = toolDefinitions(tools);
    // The last round has to end in an answer, not another lookup.
    if (!allowTools) body.tool_choice = 'none';
  }
  if (request.safetyIdentifier) body.safety_identifier = request.safetyIdentifier;
  return body;
}

async function post(
  body: Record<string, unknown>,
  apiKey: string,
  signal?: AbortSignal,
): Promise<Response> {
  return await fetch(RESPONSES_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
    ...(signal && { signal }),
  });
}

// ============================================================================
// STREAM READING
// ============================================================================

/** Parsed `data:` payloads of a server-sent event stream, one at a time. */
async function* readSse(response: Response): AsyncGenerator<Record<string, unknown>> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data);
          if (parsed && typeof parsed === 'object') yield parsed as Record<string, unknown>;
        } catch {
          // A partial or malformed event is skipped, not fatal.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

interface RoundOutcome {
  /** Every output item of the round, to send back on a tool round. */
  items: InputItem[];
  calls: Array<{ callId: string; name: string; args: string }>;
  inputTokens: number;
  outputTokens: number;
}

/** Read one model response, passing text through as it arrives. */
async function* readRound(
  response: Response,
): AsyncGenerator<{ type: 'text'; delta: string }, RoundOutcome> {
  const outcome: RoundOutcome = { items: [], calls: [], inputTokens: 0, outputTokens: 0 };

  for await (const event of readSse(response)) {
    const type = event.type;
    if (type === 'response.output_text.delta') {
      const delta = event.delta;
      if (typeof delta === 'string' && delta) yield { type: 'text', delta };
    } else if (type === 'response.output_item.done') {
      const item = event.item as InputItem | undefined;
      if (!item) continue;
      outcome.items.push(item);
      if (item.type === 'function_call') {
        outcome.calls.push({
          callId: String(item.call_id ?? ''),
          name: String(item.name ?? ''),
          args: typeof item.arguments === 'string' ? item.arguments : '{}',
        });
      }
    } else if (type === 'response.completed' || type === 'response.incomplete') {
      // `incomplete` is the output cap being reached: what was written stands.
      const usage = (event.response as { usage?: Record<string, unknown> } | undefined)?.usage;
      outcome.inputTokens = Number(usage?.input_tokens) || 0;
      outcome.outputTokens = Number(usage?.output_tokens) || 0;
    } else if (type === 'response.failed' || type === 'error') {
      const detail =
        (event.response as { error?: { message?: string } } | undefined)?.error?.message ??
        (event as { message?: string }).message ??
        'the model stopped responding';
      throw new Error(`OpenAI stream failed: ${detail}`);
    }
  }
  return outcome;
}

// ============================================================================
// TOOLS
// ============================================================================

function serialiseToolOutput(value: unknown): string {
  let text: string;
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value ?? null);
  } catch {
    text = JSON.stringify({ error: 'The result could not be read.' });
  }
  if (text.length <= MAX_TOOL_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_TOOL_OUTPUT_CHARS)}\n[Result cut: it was longer than can be read in one go. Ask for a narrower slice if the answer needs what is missing.]`;
}

async function runTool(
  tools: VascoTool[],
  call: { name: string; args: string },
  surface: VascoSurface,
): Promise<string> {
  const tool = tools.find((candidate) => candidate.name === call.name);
  if (!tool) return JSON.stringify({ error: `There is no tool called ${call.name}.` });

  let args: Record<string, unknown>;
  try {
    const parsed = JSON.parse(call.args || '{}');
    args = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return JSON.stringify({ error: 'The arguments were not valid JSON.' });
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      tool.run(args),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), TOOL_TIMEOUT_MS);
      }),
    ]);
    return serialiseToolOutput(result);
  } catch (error) {
    // The model is told the lookup failed so it can say so; it is never told why
    // in detail, because the reason can name internals.
    log.warn('Vasco tool failed', { surface, tool: call.name, error: getErrMsg(error) });
    return JSON.stringify({
      error: 'This information could not be loaded just now. Say so rather than guessing.',
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ============================================================================
// THE TURN
// ============================================================================

/**
 * Open the first request of a turn: the preferred model, then the fallback.
 * Throws {@link VascoEngineError} when neither accepts it, so a route can
 * answer with a status instead of an empty stream.
 */
async function openFirstRound(
  request: VascoTurnRequest,
  input: InputItem[],
  apiKey: string,
  structured?: { schema: Record<string, unknown>; signal: AbortSignal },
): Promise<{ response: Response; model: string }> {
  const preferred = await resolvePreferredModel(request.model.preferences, request.model.envVar);
  const candidates =
    preferred === OPENAI_FALLBACK_MODEL ? [preferred] : [preferred, OPENAI_FALLBACK_MODEL];

  let lastStatus = 0;
  for (const model of candidates) {
    try {
      const body = buildBody(request, model, input, true);
      if (structured) {
        body.stream = false;
        delete body.include;
        body.text = {
          format: { type: 'json_schema', name: 'draft', strict: true, schema: structured.schema },
        };
      }
      const response = await post(body, apiKey, structured?.signal);
      if (response.ok) return { response, model };
      lastStatus = response.status;
      if (structured) {
        // Never log the brief or retry a blocked response on a different model.
        await response.body?.cancel();
        if (lastStatus === 404) continue;
        break;
      }
      const detail = (await response.text()).slice(0, 400);
      log.warn('Vasco model request refused', {
        surface: request.surface,
        model,
        status: response.status,
        detail,
      });
    } catch (error) {
      if (structured) break;
      log.warn('Vasco model request failed', {
        surface: request.surface,
        model,
        error: getErrMsg(error),
      });
    }
  }

  if (lastStatus === 429) {
    throw new VascoEngineError('Vasco is very busy right now. Please try again in a minute.', 429);
  }
  throw new VascoEngineError('Vasco is temporarily unavailable. Please try again shortly.', 503);
}

/** Single tool-free turn. Callers validate the full response before using any text. */
export async function requestVascoDraft(
  request: Pick<VascoTurnRequest, 'model' | 'instructions' | 'safetyIdentifier'>,
  content: string,
  schema: Record<string, unknown>,
): Promise<unknown> {
  const message = { role: 'user' as const, content };
  const turn: VascoTurnRequest = {
    surface: 'team',
    model: request.model,
    instructions: request.instructions,
    safetyIdentifier: request.safetyIdentifier,
    messages: [message],
    maxOutputTokens: 2_400,
  };
  const { response } = await openFirstRound(turn, [message], getOpenAIKey(), {
    schema,
    // Nobody waits for it on screen, and a long card takes the model a while.
    signal: AbortSignal.timeout(90_000),
  });
  return await response.json();
}

/**
 * Start a turn. Resolves once the model has accepted the first request, so a
 * failure to start is an exception here rather than an error half-way through
 * a stream the browser already believes in.
 */
export async function openVascoTurn(request: VascoTurnRequest): Promise<VascoTurn> {
  let apiKey: string;
  try {
    apiKey = getOpenAIKey();
  } catch {
    throw new VascoEngineError('Vasco is not set up yet: the OpenAI key is missing.', 503);
  }

  const tools = request.tools ?? [];
  const input: InputItem[] = request.messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));

  const first = await openFirstRound(request, input, apiKey);
  const model = first.model;

  async function* events(): AsyncGenerator<VascoEvent> {
    let response = first.response;
    let text = '';
    let inputTokens = 0;
    let outputTokens = 0;
    const toolsUsed: string[] = [];

    for (let round = 0; ; round++) {
      const reader = readRound(response);
      let step = await reader.next();
      while (!step.done) {
        text += step.value.delta;
        yield step.value;
        step = await reader.next();
      }
      const outcome = step.value;
      inputTokens += outcome.inputTokens;
      outputTokens += outcome.outputTokens;

      if (outcome.calls.length === 0 || round >= MAX_TOOL_ROUNDS) break;

      const announced = new Set<string>();
      for (const call of outcome.calls) {
        if (!toolsUsed.includes(call.name)) toolsUsed.push(call.name);
        const label = tools.find((tool) => tool.name === call.name)?.status;
        if (label && !announced.has(label)) {
          announced.add(label);
          yield { type: 'status', label };
        }
      }

      const outputs = await Promise.all(
        outcome.calls.map((call) => runTool(tools, call, request.surface)),
      );
      input.push(...outcome.items);
      outcome.calls.forEach((call, index) => {
        input.push({ type: 'function_call_output', call_id: call.callId, output: outputs[index] });
      });

      const allowTools = round + 1 < MAX_TOOL_ROUNDS;
      response = await post(buildBody(request, model, input, allowTools), apiKey);
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 400);
        throw new Error(`OpenAI refused a follow-up request (${response.status}): ${detail}`);
      }
    }

    yield { type: 'done', result: { text, model, toolsUsed, inputTokens, outputTokens } };
  }

  return { model, events };
}

/** Run a turn to the end and return the whole answer. */
export async function collectVascoTurn(turn: VascoTurn): Promise<VascoTurnResult> {
  for await (const event of turn.events()) {
    if (event.type === 'done') return event.result;
  }
  throw new Error('The turn ended without a result');
}

// ============================================================================
// BROWSER STREAM
// ============================================================================

export interface VascoSseOptions {
  /**
   * Runs when the answer is complete and before the browser is told so. What
   * it returns is merged into the final `done` event (session id, citations).
   * A failure here does not lose the answer the person has already read.
   */
  onDone?: (result: VascoTurnResult) => Promise<Record<string, unknown>> | Record<string, unknown>;
}

/**
 * The turn as the event stream the chat components read:
 *
 *   data: {"type":"status","label":"Reading your policies"}
 *   data: {"type":"chunk","content":"Your life cover…"}
 *   data: {"type":"done", ...}
 *   data: {"type":"error","message":"…"}
 */
export function vascoSseStream(
  turn: VascoTurn,
  options: VascoSseOptions = {},
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const send = (controller: ReadableStreamDefaultController<Uint8Array>, payload: unknown) =>
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of turn.events()) {
          if (event.type === 'text') {
            send(controller, { type: 'chunk', content: event.delta });
          } else if (event.type === 'status') {
            send(controller, { type: 'status', label: event.label });
          } else {
            let extra: Record<string, unknown> = {};
            try {
              extra = (await options.onDone?.(event.result)) ?? {};
            } catch (error) {
              log.error('Vasco turn finished but could not be recorded', error);
            }
            send(controller, { type: 'done', citations: [], artifacts: [], ...extra });
          }
        }
      } catch (error) {
        log.error('Vasco stream interrupted', error);
        send(controller, {
          type: 'error',
          message: 'Vasco was interrupted before finishing. Please try again.',
        });
      } finally {
        controller.close();
      }
    },
  });
}
