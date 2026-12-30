/**
 * Vasco Routes — Public AI Financial Navigator
 * 
 * Thin route dispatcher for the "Ask Vasco" public chatbot.
 * All business logic lives in vasco-service.ts, vasco-rag-service.ts,
 * and vasco-analytics-service.ts.
 * 
 * Public Routes:
 *   GET  /vasco/status       — Feature flag check (nav visibility)
 *   POST /vasco/chat         — Chat with Vasco (rate-limited, RAG-augmented)
 *   POST /vasco/feedback     — Submit feedback on a response
 *   POST /vasco/handoff      — Submit adviser callback request (lead capture)
 *   POST /vasco/chat/stream  — Streaming chat with Vasco (SSE — real-time token delivery)
 *   POST /vasco/session      — Save conversation
 *   GET  /vasco/session/:sessionId — Load conversation
 *   DELETE /vasco/session/:sessionId — Delete conversation
 * 
 * Admin Routes:
 *   GET  /vasco/config       — Get full feature flag config
 *   PUT  /vasco/config       — Toggle feature flag
 *   POST /vasco/index        — One step of a knowledge index rebuild (call until done)
 *   GET  /vasco/index        — Get current index status
 *   DELETE /vasco/index      — Clear the article index
 *   GET  /vasco/analytics    — Get analytics summary (last 7 days)
 *   GET  /vasco/feedback     — Get recent feedback entries
 *   GET  /vasco/handoffs     — Get handoff requests
 *   PUT  /vasco/handoffs/:id — Update handoff status
 */

import { Hono, type Context } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import {
  getVascoConfig,
  getVascoStatus,
  updateVascoConfig,
  chat,
  chatStream,
  saveSession,
  loadSession,
  deleteSession,
} from './vasco-service.ts';
import { evaluateVascoPublicGuardrails } from './vasco-guardrails.ts';
import {
  rebuildIndexStep,
  getIndexStatus,
  clearArticleIndex,
} from './vasco-rag-service.ts';
import {
  trackChatEvent,
  trackGuardrailEvent,
  trackTopic,
  submitFeedback,
  getRecentFeedback,
  createHandoff,
  getHandoffs,
  updateHandoffStatus,
  getAnalyticsSummary,
} from './vasco-analytics-service.ts';
import { corsResponseHeaders } from './cors-origin.ts';
import {
  VASCO_CHAT_IP_LIMIT_PER_HOUR,
  checkIpOnlyRateLimit,
  checkPublicFormRateLimit,
} from './public-form-rate-limit.ts';
import { body as validBody, validateBody } from './validate.ts';
import { extractClientIp } from '../../../shared/submissions/blockedIpAddresses.ts';

const app = new Hono();
const log = createModuleLogger('vasco-routes');

// What a visitor who has not signed in may store: room for the longest real
// chat (Vasco's answers run to about 3,000 characters), and an end to it.
const short = z.string().trim().min(1).max(300);
const FeedbackSchema = z.object({
  sessionId: short,
  messageContent: z.string().min(1).max(20_000),
  rating: z.enum(['positive', 'negative']),
  comment: z.string().max(2_000).optional(),
});
const SaveSessionSchema = z.object({
  sessionId: short,
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8_000),
        timestamp: short,
        citations: z.array(z.object({ title: short, slug: short, url: short })).max(20).optional(),
      }),
    )
    .min(1)
    .max(60),
});

/** Refuses an address that has stored too much from the chat this hour. */
async function overChatLimit(c: Context): Promise<Response | null> {
  const limit = await checkIpOnlyRateLimit(
    'vasco-chat',
    (n) => c.req.header(n),
    VASCO_CHAT_IP_LIMIT_PER_HOUR,
  );
  return limit.allowed
    ? null
    : c.json({ error: 'Too many requests from this connection. Please try again later.' }, 429);
}

// Root handler
app.get('/', (c) => c.json({ service: 'vasco', status: 'active' }));

// ============================================================================
// PUBLIC: Feature flag status (lightweight — used by frontend nav)
// ============================================================================

app.get('/status', asyncHandler(async (c) => {
  const config = await getVascoStatus();
  return c.json({ enabled: config.enabled });
}));

// ============================================================================
// PUBLIC: Chat with Vasco (rate-limited, RAG-augmented, analytics-tracked)
// ============================================================================

app.post('/chat', asyncHandler(async (c) => {
  // Check feature flag first
  const config = await getVascoStatus();
  if (!config.enabled) {
    return c.json(
      { error: 'Vasco is temporarily unavailable. Please check back soon.' },
      503
    );
  }

  // Extract IP for rate limiting — Cloudflare's CF-Connecting-IP first; the
  // first X-Forwarded-For entry is caller-controlled.
  const ip = extractClientIp((n) => c.req.header(n)) || 'unknown';

  // Parse request body
  const body = await c.req.json();
  const { messages, sessionId, visitorId } = body;

  const guardrail = await evaluateVascoPublicGuardrails({ ip, visitorId, messages });
  if (!guardrail.allowed) {
    if (guardrail.analyticsEvent) {
      trackGuardrailEvent({
        type: guardrail.analyticsEvent,
        estimatedTokens: guardrail.estimatedTokens,
      }).catch(() => {});
    }
    return c.json(
      {
        error: guardrail.reason || 'Vasco is temporarily unavailable. Please try again shortly.',
        code: guardrail.code,
        rateLimited: guardrail.code === 'rate_limited' || guardrail.code === 'circuit_breaker',
        limitReached:
          guardrail.code === 'circuit_breaker' ||
          (guardrail.code === 'rate_limited' && guardrail.remaining === 0),
        remaining: guardrail.remaining,
      },
      guardrail.status as 400 | 429 | 503
    );
  }

  // Call the service (includes RAG retrieval + citations)
  const result = await chat({ messages, sessionId, safetyIdentifier: guardrail.safetyIdentifier });

  // Track analytics (non-blocking — fire and forget)
  const lastUserMsg = [...messages].reverse().find((m: { role: string }) => m.role === 'user');
  Promise.all([
    trackChatEvent({
      ip,
      sessionId: result.sessionId,
      hadRagContext: result.hadRagContext,
      estimatedTokens: guardrail.estimatedTokens,
    }),
    lastUserMsg ? trackTopic(lastUserMsg.content) : Promise.resolve(),
  ]).catch(() => {});

  return c.json({
    reply: result.reply,
    sessionId: result.sessionId,
    remaining: guardrail.remaining,
    citations: result.citations,
  });
}));

// ============================================================================
// PUBLIC: Submit feedback on a Vasco response
// ============================================================================

app.post('/feedback', validateBody(FeedbackSchema), asyncHandler(async (c) => {
  const overLimit = await overChatLimit(c);
  if (overLimit) return overLimit;

  const entry = await submitFeedback(validBody(c, FeedbackSchema));

  return c.json({ success: true, feedbackId: entry.id });
}));

// ============================================================================
// PUBLIC: Submit adviser handoff request (lead capture)
// ============================================================================

app.post('/handoff', asyncHandler(async (c) => {
  const body = await c.req.json();
  const { sessionId, name, email, phone, topic, conversationSummary } = body;

  if (![name, email, topic].every((value) => typeof value === 'string' && value.trim())) {
    return c.json({ error: 'name, email, and topic are required' }, 400);
  }

  // Basic email validation
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: 'Please provide a valid email address' }, 400);
  }

  // Each one puts a card on the To-Do board and sends two emails.
  const limit = await checkPublicFormRateLimit('vasco-handoff', email, (n) => c.req.header(n));
  if (!limit.allowed) {
    return c.json({ error: 'You have asked several times already. Please try again later.' }, 429);
  }

  const handoff = await createHandoff({
    sessionId: sessionId || 'unknown',
    name,
    email,
    phone: typeof phone === 'string' ? phone : undefined,
    topic,
    conversationSummary: typeof conversationSummary === 'string'
      ? conversationSummary
      : 'No conversation summary provided',
  });

  return c.json({
    success: true,
    handoffId: handoff.id,
    message: 'Thank you! A Navigate Wealth adviser will be in touch within 24 hours.',
  });
}));

// ============================================================================
// PUBLIC: Streaming chat with Vasco (SSE — real-time token delivery)
// ============================================================================

app.post('/chat/stream', asyncHandler(async (c) => {
  // Check feature flag first
  const config = await getVascoStatus();
  if (!config.enabled) {
    return c.json(
      { error: 'Vasco is temporarily unavailable. Please check back soon.' },
      503
    );
  }

  // Extract IP for rate limiting — Cloudflare's CF-Connecting-IP first; the
  // first X-Forwarded-For entry is caller-controlled.
  const ip = extractClientIp((n) => c.req.header(n)) || 'unknown';

  // Parse request body
  const body = await c.req.json();
  const { messages, sessionId, visitorId } = body;

  const guardrail = await evaluateVascoPublicGuardrails({ ip, visitorId, messages });
  if (!guardrail.allowed) {
    if (guardrail.analyticsEvent) {
      trackGuardrailEvent({
        type: guardrail.analyticsEvent,
        estimatedTokens: guardrail.estimatedTokens,
      }).catch(() => {});
    }
    return c.json(
      {
        error: guardrail.reason || 'Vasco is temporarily unavailable. Please try again shortly.',
        code: guardrail.code,
        rateLimited: guardrail.code === 'rate_limited' || guardrail.code === 'circuit_breaker',
        limitReached:
          guardrail.code === 'circuit_breaker' ||
          (guardrail.code === 'rate_limited' && guardrail.remaining === 0),
        remaining: guardrail.remaining,
      },
      guardrail.status as 400 | 429 | 503
    );
  }

  const result = await chatStream({ messages, sessionId, safetyIdentifier: guardrail.safetyIdentifier });

  // Track analytics (non-blocking)
  const lastUserMsg = [...messages].reverse().find((m: { role: string }) => m.role === 'user');
  Promise.all([
    trackChatEvent({
      ip,
      sessionId: result.sessionId,
      hadRagContext: result.hadRagContext,
      estimatedTokens: guardrail.estimatedTokens,
    }),
    lastUserMsg ? trackTopic(lastUserMsg.content) : Promise.resolve(),
  ]).catch(() => {});

  return new Response(result.stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      // Allow-list, not '*'. This endpoint is deliberately unauthenticated —
      // Vasco answers the public site — so '*' leaked no private data here.
      // It is narrowed anyway so the site's own origins are the ones that can
      // spend the rate-limit budget (and the OpenAI spend behind it) from a
      // browser, rather than any page on the internet embedding the widget.
      ...corsResponseHeaders(c.req.header('origin')),
      'X-Vasco-Remaining': String(guardrail.remaining),
    },
  });
}));

// ============================================================================
// PUBLIC: Session persistence — save conversation
// ============================================================================

app.post('/session', validateBody(SaveSessionSchema), asyncHandler(async (c) => {
  const overLimit = await overChatLimit(c);
  if (overLimit) return overLimit;

  const { sessionId, messages } = validBody(c, SaveSessionSchema);
  await saveSession(sessionId, {
    sessionId,
    messages,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  return c.json({ success: true, sessionId });
}));

// ============================================================================
// PUBLIC: Session persistence — load conversation
// ============================================================================

app.get('/session/:sessionId', asyncHandler(async (c) => {
  const sessionId = c.req.param('sessionId')!;
  if (!sessionId) return c.json({ error: 'Missing sessionId' }, 400);
  const session = await loadSession(sessionId);

  if (!session) {
    return c.json({ success: true, found: false, messages: [] });
  }

  return c.json({ success: true, found: true, ...session });
}));

// ============================================================================
// PUBLIC: Session persistence — delete conversation
// ============================================================================

app.delete('/session/:sessionId', asyncHandler(async (c) => {
  const sessionId = c.req.param('sessionId')!;
  if (!sessionId) return c.json({ error: 'Missing sessionId' }, 400);
  await deleteSession(sessionId);
  return c.json({ success: true });
}));

// ============================================================================
// ADMIN: Get Vasco configuration
// ============================================================================

app.get('/config', requireAdmin, asyncHandler(async (c) => {
  const config = await getVascoConfig();
  return c.json({ success: true, config });
}));

// ============================================================================
// ADMIN: Update Vasco configuration (toggle feature flag)
// ============================================================================

app.put('/config', requireAdmin, asyncHandler(async (c) => {
  const userId = c.get('userId') as string;
  const body = await c.req.json();

  if (typeof body.enabled !== 'boolean') {
    return c.json({ error: 'enabled must be a boolean' }, 400);
  }

  const config = await updateVascoConfig(body.enabled, userId);
  log.info('Vasco config updated by admin', { userId, enabled: body.enabled });
  return c.json({ success: true, config });
}));

// ============================================================================
// ADMIN: Rebuild the knowledge index, one bounded step per request
// ============================================================================

/**
 * Does a bounded slice of the rebuild and says whether there is more
 * (`done: false`); the admin UI calls again until there is not. One request
 * cannot do the whole rebuild: on 2026-12-02 it ran out of CPU every time
 * (546 WORKER_RESOURCE_LIMIT). Body: `{ skip?: string[] }` — the `failedKeys`
 * of earlier steps, so a source that keeps failing is not retried forever.
 */
app.post('/index', requireAdmin, asyncHandler(async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { skip?: unknown };
  const skip = Array.isArray(body.skip)
    ? body.skip.filter((k): k is string => typeof k === 'string').slice(0, 1000)
    : [];
  const result = await rebuildIndexStep({ skip });
  log.info('Knowledge index rebuild step run by admin', {
    done: result.done,
    remaining: result.remaining,
    reembedded: result.reembedded,
  });
  return c.json({ success: true, ...result });
}));

// ============================================================================
// ADMIN: Get knowledge index status
// ============================================================================

/**
 * Everything the Knowledge tab needs: what is indexed (articles + KB entries),
 * how many published articles / live entries exist right now, and how many of
 * each are still waiting to be indexed. `indexed: false` means no index
 * document exists at all.
 */
app.get('/index', requireAdmin, asyncHandler(async (c) => {
  const status = await getIndexStatus();
  return c.json({ success: true, ...status });
}));

// ============================================================================
// ADMIN: Clear article index
// ============================================================================

app.delete('/index', requireAdmin, asyncHandler(async (c) => {
  await clearArticleIndex();
  log.info('Article index cleared by admin');
  return c.json({ success: true });
}));

// ============================================================================
// ADMIN: Get analytics summary
// ============================================================================

app.get('/analytics', requireAdmin, asyncHandler(async (c) => {
  const summary = await getAnalyticsSummary();
  return c.json({ success: true, ...summary });
}));

// ============================================================================
// ADMIN: Get recent feedback
// ============================================================================

app.get('/feedback', requireAdmin, asyncHandler(async (c) => {
  const limit = parseInt(c.req.query('limit') || '20');
  const entries = await getRecentFeedback(limit);
  return c.json({ success: true, feedback: entries, total: entries.length });
}));

// ============================================================================
// ADMIN: Get handoff requests
// ============================================================================

app.get('/handoffs', requireAdmin, asyncHandler(async (c) => {
  const status = c.req.query('status') as 'new' | 'contacted' | 'converted' | 'closed' | undefined;
  const handoffs = await getHandoffs(status || undefined);
  return c.json({ success: true, handoffs, total: handoffs.length });
}));

// ============================================================================
// ADMIN: Update handoff status
// ============================================================================

app.put('/handoffs/:id', requireAdmin, asyncHandler(async (c) => {
  const id = c.req.param('id')!;
  if (!id) return c.json({ error: 'Missing id' }, 400);
  const body = await c.req.json();

  if (!body.status || !['new', 'contacted', 'converted', 'closed'].includes(body.status)) {
    return c.json({ error: 'status must be one of: new, contacted, converted, closed' }, 400);
  }

  const updated = await updateHandoffStatus(id, body.status);
  if (!updated) {
    return c.json({ error: 'Handoff request not found' }, 404);
  }

  return c.json({ success: true, handoff: updated });
}));

export default app;
