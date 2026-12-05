/**
 * A stand-in for OpenAI's Responses API, as the Vasco engine reads it: a
 * server-sent event stream per request. Tests queue the rounds a conversation
 * should go through and then read back what the engine posted.
 */
import { vi } from 'vitest';

export interface FakeCall {
  name: string;
  args: Record<string, unknown>;
  callId?: string;
}

function stream(events: unknown[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
}

const completed = (input = 10, output = 5) => ({
  type: 'response.completed',
  response: { usage: { input_tokens: input, output_tokens: output } },
});

/** A round in which the model writes `text`, in the pieces given. */
export function textRound(text: string | string[], usage?: { input: number; output: number }) {
  const pieces = Array.isArray(text) ? text : [text];
  return new Response(
    stream([
      ...pieces.map((delta) => ({ type: 'response.output_text.delta', delta })),
      {
        type: 'response.output_item.done',
        item: { type: 'message', role: 'assistant', content: pieces.join('') },
      },
      completed(usage?.input, usage?.output),
    ]),
    { status: 200 },
  );
}

/** A round in which the model asks for lookups instead of answering. */
export function toolRound(calls: FakeCall[]) {
  return new Response(
    stream([
      { type: 'response.output_item.done', item: { type: 'reasoning', encrypted_content: 'enc' } },
      ...calls.map((call, index) => ({
        type: 'response.output_item.done',
        item: {
          type: 'function_call',
          call_id: call.callId ?? `call_${index + 1}`,
          name: call.name,
          arguments: JSON.stringify(call.args),
        },
      })),
      completed(),
    ]),
    { status: 200 },
  );
}

/** A round that fails part-way through. */
export function failedRound(message = 'server_error') {
  return new Response(stream([{ type: 'response.failed', response: { error: { message } } }]), {
    status: 200,
  });
}

/** A request the API refuses outright. */
export function refusedRound(status: number, detail = 'refused') {
  return new Response(detail, { status });
}

export type ResponsesBody = {
  model: string;
  instructions: string;
  input: Array<Record<string, unknown>>;
  tools?: Array<{ name: string; strict: boolean; parameters: Record<string, unknown> }>;
  tool_choice?: string;
  reasoning?: { effort: string };
  include?: string[];
  store: boolean;
  stream: boolean;
  max_output_tokens: number;
  safety_identifier?: string;
};

/**
 * Install a `fetch` that answers Responses API requests from a queue, in
 * order. Any other URL gets a 404, so a test notices an unexpected call.
 */
export function installResponsesApi() {
  const queue: Response[] = [];
  const fetchMock = vi.fn(async (url: unknown) => {
    if (String(url).includes('/v1/responses')) {
      const next = queue.shift();
      if (!next) throw new Error('The test did not queue enough model rounds');
      return next;
    }
    return new Response('not found', { status: 404 });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  return {
    fetchMock,
    queue: (...rounds: Response[]) => queue.push(...rounds),
    reset: () => {
      queue.length = 0;
      fetchMock.mockClear();
    },
    /** Every body posted to the Responses API, in order. */
    bodies: (): ResponsesBody[] =>
      fetchMock.mock.calls
        .filter(([url]) => String(url).includes('/v1/responses'))
        .map((call) => JSON.parse(((call as unknown[])[1] as { body: string }).body)),
  };
}

/** Read a browser-facing event stream to the end as parsed events. */
export async function readEvents(source: ReadableStream<Uint8Array> | Response) {
  const body = source instanceof Response ? source.body! : source;
  const text = await new Response(body).text();
  return text
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>);
}
