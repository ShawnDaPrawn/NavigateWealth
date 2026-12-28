/**
 * Vasco in the client portal: one turn of conversation about one client.
 *
 * The conversation itself runs on the shared engine (`vasco-engine.ts`) with
 * the portal surface's brief and tools (`vasco-surfaces.ts`). What lives here
 * is the part specific to the portal: the saved conversation a turn belongs
 * to, and the HTTP response the chat components read.
 *
 * This file used to assemble the client's whole record into the prompt of
 * every message and post it to Chat Completions. Vasco now starts from a
 * dozen-line snapshot and reads the parts of the record a question needs.
 */
import { createModuleLogger } from './stderr-logger.ts';
import { corsResponseHeaders } from './cors-origin.ts';
import {
  VascoEngineError,
  collectVascoTurn,
  openVascoTurn,
  vascoSseStream,
  type VascoMessage,
} from './vasco-engine.ts';
import { SURFACE_AGENT_ID, articlesNamedIn, preparePortalTurn } from './vasco-surfaces.ts';
import { appendAdvisorSessionMessages, ensureAdvisorSession } from './ai-advisor-store.ts';

const log = createModuleLogger('ai-advisor');

/** The portal surface's id in AI Management (knowledge scope, house instructions). */
export const ADVISOR_AGENT_ID = SURFACE_AGENT_ID.portal;

export function normalizeAdvisorChatMessages(clientMessages: unknown): VascoMessage[] | null {
  if (!clientMessages || !Array.isArray(clientMessages) || clientMessages.length === 0) {
    return null;
  }
  return clientMessages
    .filter(
      (m: { role?: unknown; content?: unknown }) =>
        (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string',
    )
    .map((m: { role: string; content: string }) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    }));
}

export interface AdvisorTurnOptions {
  /** True when staff opened the conversation from the client's profile. */
  openedByStaff?: boolean;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Answer the latest message in a portal conversation as a server-sent event
 * stream, and save both sides of the exchange to the client's session.
 *
 * `subjectUserId` is the client the conversation is about. The caller has
 * already established that the person asking may see that client.
 */
export async function buildAdvisorSseResponse(
  subjectUserId: string,
  clientMessages: unknown,
  sessionId: unknown,
  /**
   * The caller's `Origin` header, used to answer CORS from the allow-list
   * instead of `*`. An absent origin simply omits the allow header, which is
   * the deny.
   */
  requestOrigin?: string | null,
  options: AdvisorTurnOptions = {},
): Promise<Response> {
  const messages = normalizeAdvisorChatMessages(clientMessages);
  if (!messages || messages.length === 0) {
    return jsonResponse({ error: 'messages array is required' }, 400);
  }

  const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user');

  // The model accepts the turn before anything is saved, so a turn that cannot
  // start leaves no half-recorded exchange behind.
  let prepared: Awaited<ReturnType<typeof preparePortalTurn>>;
  let turn: Awaited<ReturnType<typeof openVascoTurn>>;
  try {
    prepared = await preparePortalTurn({
      clientId: subjectUserId,
      messages,
      openedByStaff: options.openedByStaff,
    });
    turn = await openVascoTurn(prepared.request);
  } catch (error) {
    if (error instanceof VascoEngineError) {
      return jsonResponse({ error: error.message }, error.status);
    }
    throw error;
  }

  const session = await ensureAdvisorSession(
    subjectUserId,
    typeof sessionId === 'string' ? sessionId : null,
    lastUserMessage?.content,
  );

  if (lastUserMessage) {
    await appendAdvisorSessionMessages(
      subjectUserId,
      session.id,
      [{ role: 'user', content: lastUserMessage.content, timestamp: new Date().toISOString() }],
      lastUserMessage.content,
    );
  }

  const stream = vascoSseStream(turn, {
    onDone: async (result) => {
      const citations = await articlesNamedIn(result.text);
      if (result.text) {
        await appendAdvisorSessionMessages(subjectUserId, session.id, [
          {
            role: 'assistant',
            content: result.text,
            timestamp: new Date().toISOString(),
            citations,
            artifacts: [],
          },
        ]);
      }
      log.info('Portal turn answered', {
        model: result.model,
        lookups: result.toolsUsed,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
      });
      return { sessionId: session.id, citations };
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      // Allow-list, not '*' — this stream carries the signed-in client's
      // financial context. See cors-origin.ts.
      ...corsResponseHeaders(requestOrigin),
    },
  });
}

/**
 * Answer one message outside a saved session and return the whole reply. Used
 * by the older non-streaming `/chat` route.
 */
export async function answerAdvisorMessage(
  subjectUserId: string,
  message: string,
): Promise<string> {
  const prepared = await preparePortalTurn({
    clientId: subjectUserId,
    messages: [{ role: 'user', content: message }],
  });
  const result = await collectVascoTurn(await openVascoTurn(prepared.request));
  if (!result.text) throw new Error('Vasco did not return an answer');
  return result.text;
}
