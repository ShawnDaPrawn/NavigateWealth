import { Hono } from 'npm:hono';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { constantTimeEqual } from './crypto-utils.ts';
import * as kv from './kv_store.tsx';
import { logger as log } from './stderr-logger.ts';
import {
  buildOpenClawEvent,
  normaliseOpenClawCapabilityList,
  OPENCLAW_CAPABILITY_REGISTRY,
  OPENCLAW_EVENT_HISTORY_KEY,
  OPENCLAW_EVENT_KEY_PREFIX,
  type OpenClawEventSummary,
} from './openclaw-gateway.ts';

const app = new Hono();

function getOpenClawSecret(): string {
  return String(
    Deno.env.get('NW_OPENCLAW_GATEWAY_SECRET') || Deno.env.get('OPENCLAW_GATEWAY_SECRET') || '',
  ).trim();
}

function getAllowedCapabilities() {
  return normaliseOpenClawCapabilityList(Deno.env.get('NW_OPENCLAW_ALLOWED_CAPABILITIES'));
}

function hasValidOpenClawSecret(c: {
  req: { header: (name: string) => string | undefined };
}): boolean {
  const expected = getOpenClawSecret();
  if (!expected) return false;

  const explicit = String(c.req.header('X-OpenClaw-Secret') || '').trim();
  const authHeader = String(c.req.header('Authorization') || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';

  return constantTimeEqual(explicit, expected) || constantTimeEqual(bearer, expected);
}

/**
 * Put the event on the list of the latest hundred. The event itself is stored by
 * then, so a list that cannot be read is left as it is: writing it anew would
 * take the other events off it.
 */
async function appendEventSummary(summary: OpenClawEventSummary) {
  try {
    const current = await kv.get(OPENCLAW_EVENT_HISTORY_KEY);
    const history = Array.isArray(current) ? (current as OpenClawEventSummary[]) : [];
    await kv.set(OPENCLAW_EVENT_HISTORY_KEY, [summary, ...history].slice(0, 100));
  } catch (error) {
    log.warn('OpenClaw event stored, but not put on the list of the latest', { error });
  }
}

app.get('/health', (c) => {
  const configured = Boolean(getOpenClawSecret());
  const allowedCapabilities = getAllowedCapabilities();

  return c.json({
    service: 'openclaw-gateway',
    status: configured ? 'ready' : 'not_configured',
    configured,
    allowedCapabilities,
  });
});

app.get('/capabilities', requireAdmin, (c) => {
  const allowed = new Set(getAllowedCapabilities());
  return c.json({
    success: true,
    capabilities: OPENCLAW_CAPABILITY_REGISTRY.map((capability) => ({
      ...capability,
      enabled: allowed.has(capability.id),
    })),
  });
});

app.get(
  '/events/latest',
  requireAdmin,
  asyncHandler(async (c) => {
    const events = (await kv.get(OPENCLAW_EVENT_HISTORY_KEY)) as OpenClawEventSummary[] | null;
    return c.json({ success: true, events: Array.isArray(events) ? events : [] });
  }),
);

app.post('/events', async (c) => {
  if (!getOpenClawSecret()) {
    return c.json({ success: false, error: 'OpenClaw gateway secret is not configured' }, 503);
  }

  if (!hasValidOpenClawSecret(c)) {
    return c.json({ success: false, error: 'Unauthorized OpenClaw request' }, 401);
  }

  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ success: false, error: 'Request body must be a JSON object' }, 400);
  }

  const result = buildOpenClawEvent(body, getAllowedCapabilities());
  if (result.error) {
    return c.json({ success: false, error: result.error }, 400);
  }

  const event = result.event!;
  const summary = {
    id: event.id,
    capability: event.capability,
    source: event.source,
    eventType: event.eventType,
    correlationId: event.correlationId,
    receivedAt: event.receivedAt,
    status: event.status,
    requiresReview: event.requiresReview,
  };

  await kv.set(`${OPENCLAW_EVENT_KEY_PREFIX}${event.id}`, event);
  await appendEventSummary(summary);

  log.info('OpenClaw event accepted', {
    eventId: event.id,
    capability: event.capability,
    source: event.source,
    requiresReview: event.requiresReview,
  });

  return c.json({
    success: true,
    event: summary,
    action: event.requiresReview ? 'recorded_for_review' : 'acknowledged',
  });
});

export default app;
