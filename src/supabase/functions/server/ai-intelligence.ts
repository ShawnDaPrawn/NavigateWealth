/**
 * Vasco for the team — routes
 *
 * The practice co-pilot staff reach from the admin panel (Ask Vasco in the
 * Advice Engine). It answers from live platform data by looking things up:
 * any client's record, the book as a whole, the to-do list, the asker's
 * calendar, the practice dashboard, the platform map and the knowledge
 * library. The conversation runs on the shared engine (`vasco-engine.ts`)
 * with the team surface's brief and tools (`vasco-surfaces.ts`).
 *
 * The route prefix is still `/ai-intelligence`, the name this assistant had
 * before it became one of Vasco's three surfaces; the SPA and saved history
 * are keyed to it.
 */

import { Hono } from 'npm:hono';
import type { Context, Next } from 'npm:hono';
import { createClient } from './supabase-sdk.ts';
import { z } from 'npm:zod@4.6.7';
import * as kv from './kv_store.tsx';
import { enforceAccountSecurity, AuthError } from './auth-mw.ts';
import { resolveTrustedRole } from './constants.ts';
import { isPlatformAdminRole } from './client-access.ts';
import { aiUsageLimit } from './ai-usage-limit.ts';
import { readTokenIssuedAt, readTokenSessionId } from './jwt-claims.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { corsResponseHeaders } from './cors-origin.ts';
import { noteRequestActor } from './request-context.ts';
import { validateBody, body as validatedBody } from './validate.ts';
import {
  VascoEngineError,
  collectVascoTurn,
  openVascoTurn,
  vascoSseStream,
  type VascoMessage,
} from './vasco-engine.ts';
import { SURFACE_AGENT_ID, articlesNamedIn, prepareTeamTurn } from './vasco-surfaces.ts';
import type { VascoStaffMember } from './vasco-tools.ts';

const app = new Hono();
const log = createModuleLogger('ai-intelligence');

/**
 * This surface's id in AI Management. Knowledge entries scoped to it — the
 * team-only library, such as the Financial Planning Handbook — reach this
 * surface and no client-facing one.
 */
export const INTELLIGENCE_AGENT_ID = SURFACE_AGENT_ID.team;

// Root handlers
app.get('/', (c) => c.json({ service: 'ai-intelligence', status: 'active' }));
app.get('', (c) => c.json({ service: 'ai-intelligence', status: 'active' }));

// Lazy Supabase client — must NOT be top-level to avoid deployment crashes in edge functions.
const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const getOpenAIKey = () => Deno.env.get('OPENAI_API_KEY');

/**
 * Authentication middleware for admin routes
 */
async function requireAdmin(c: Context, next: Next) {
  try {
    const authHeader = c.req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ error: 'Unauthorized: Missing or invalid token' }, 401);
    }

    const token = authHeader.split(' ')[1];
    const {
      data: { user },
      error,
    } = await getSupabase().auth.getUser(token);

    if (error || !user) {
      return c.json({ error: 'Unauthorized: Invalid user session' }, 401);
    }

    // Same account-security policy as auth-mw (P1.2). This middleware verifies
    // the token itself, and every hand-rolled copy of that had skipped this —
    // so a SUSPENDED or DELETED account kept full access here for as long as
    // its JWT stayed valid. Suspending an account does not invalidate an
    // already-issued token.
    try {
      await enforceAccountSecurity(
        user.id,
        readTokenIssuedAt(token),
        readTokenSessionId(token),
        resolveTrustedRole(user),
      );
    } catch (securityError) {
      if (securityError instanceof AuthError) {
        return c.json(
          { error: securityError.message, code: securityError.code },
          securityError.statusCode as 403,
        );
      }
      throw securityError;
    }

    // Role from the TRUSTED resolver, as every auth-mw guard does — not from
    // the KV profile, a second copy that can drift from it. Platform admins
    // only: this used to admit any adviser, and `/chat` loads the full context
    // of whatever clientId it is given while `/search-clients` searches every
    // profile, with no check that the client was theirs. Every caller is in
    // the admin panel.
    const role = resolveTrustedRole(user);
    if (!isPlatformAdminRole(role)) {
      log.info('❌ AI Intelligence access denied', { role });
      return c.json({ error: 'Forbidden: Authorized role required' }, 403);
    }

    // The audit trail reads the verified principal from here (request-context.ts).
    noteRequestActor({ id: user.id, role, email: user.email ?? undefined });

    const profile = await kv.get(`user_profile:${user.id}:personal_info`);

    // Attach user info to context. `userId` is what aiUsageLimit reads for the
    // per-user cap; without it only the per-IP cap applied here.
    c.set('user', user);
    c.set('userId', user.id);
    c.set('userRole', role);
    c.set('profile', profile);

    await next();
  } catch (error) {
    log.error('Auth middleware error:', error);
    return c.json({ error: 'Authentication failed' }, 500);
  }
}

/**
 * Search for clients by name or partial identifier
 * Excludes soft-deleted, suspended, and closed accounts
 */
async function searchClients(searchTerm: string) {
  try {
    // Fetch all user profiles from KV store
    const { data, error } = await getSupabase()
      .from('kv_store_91ed8379')
      .select('*')
      .like('key', 'user_profile:%:personal_info');

    if (error) throw error;

    log.info(
      `🔍 Searching clients for term: "${searchTerm}", found ${data?.length || 0} total profiles`,
    );

    // Filter profiles by search term
    const searchLower = searchTerm.toLowerCase();
    const textMatches = (data || [])
      .filter((item) => {
        const profile = item.value;
        if (!profile) return false;

        // Exclude admin users from client search
        if (profile.role === 'admin' || profile.role === 'super_admin') {
          return false;
        }

        // Check accountStatus — exclude closed and suspended accounts
        const excludedAccountStatuses = ['closed', 'suspended'];
        if (profile.accountStatus && excludedAccountStatuses.includes(profile.accountStatus)) {
          return false;
        }

        // Only include approved clients and those in application stages
        // If no applicationStatus is set, include by default (for backwards compatibility)
        const excludedStatuses = ['archived', 'rejected', 'withdrawn', 'cancelled', 'suspended'];

        if (profile.applicationStatus) {
          // If status exists and is explicitly excluded, filter out
          if (excludedStatuses.includes(profile.applicationStatus)) {
            return false;
          }
        }

        // Get name fields (handle different field name variations)
        const firstName =
          profile.firstName || profile.first_name || profile.personalInformation?.firstName || '';
        const lastName =
          profile.surname || profile.last_name || profile.personalInformation?.lastName || '';
        const email = profile.email || profile.personalInformation?.email || '';
        const fullName = `${firstName} ${lastName}`.toLowerCase();

        // Match against search term
        return (
          firstName.toLowerCase().includes(searchLower) ||
          lastName.toLowerCase().includes(searchLower) ||
          fullName.includes(searchLower) ||
          email.toLowerCase().includes(searchLower)
        );
      })
      .slice(0, 20) // Take extra to account for security-filtered removals
      .map((item) => {
        // Extract user_id from key pattern: user_profile:{userId}:personal_info
        const userIdMatch = item.key.match(/user_profile:([^:]+):/);
        const userId = userIdMatch ? userIdMatch[1] : null;

        const profile = item.value;

        return {
          user_id: userId,
          first_name:
            profile.firstName || profile.first_name || profile.personalInformation?.firstName || '',
          last_name:
            profile.surname || profile.last_name || profile.personalInformation?.lastName || '',
          email: profile.email || profile.personalInformation?.email || '',
          phone:
            profile.phone || profile.phoneNumber || profile.personalInformation?.cellphone || '',
        };
      })
      .filter((profile) => profile.user_id && profile.first_name); // Only return profiles with valid user_id and name

    // Cross-reference security entries to exclude soft-deleted and suspended accounts
    const validProfiles: typeof textMatches = [];
    for (const profile of textMatches) {
      try {
        const security = await kv.get(`security:${profile.user_id}`);
        if (security?.deleted === true) {
          log.info('Excluding deleted client from search results', { userId: profile.user_id });
          continue;
        }
        if (security?.suspended === true) {
          log.info('Excluding suspended client from search results', { userId: profile.user_id });
          continue;
        }
        validProfiles.push(profile);
      } catch {
        // If security entry doesn't exist or errors, include the profile
        validProfiles.push(profile);
      }
      if (validProfiles.length >= 10) break;
    }

    // Note: Orphaned KV profiles (auth account fully removed) are handled by
    // the periodic cleanup job at POST /clients/maintenance/cleanup, which
    // marks them accountStatus:'closed'. This avoids expensive per-request
    // auth.admin.getUserById() calls during search.

    log.info(
      `✅ Found ${validProfiles.length} matching active client profiles (from ${textMatches.length} text matches)`,
    );

    return validProfiles;
  } catch (error) {
    log.error('Error searching clients:', error);
    return [];
  }
}

/**
 * GET /status - Check API configuration status
 */
app.get('/status', requireAdmin, async (c) => {
  try {
    const configured = !!getOpenAIKey();
    // Don't expose any part of the API key to frontend for security

    return c.json({
      configured,
    });
  } catch (error) {
    log.error('Error checking status:', error);
    return c.json({ error: 'Failed to check status' }, 500);
  }
});

// ============================================================================
// THE CONVERSATION
// ============================================================================

/** Who is asking, from the verified token and their own profile. */
function staffMember(c: Context): VascoStaffMember {
  const user = c.get('user') as { id: string; user_metadata?: Record<string, unknown> };
  const profile = (c.get('profile') ?? {}) as Record<string, unknown>;
  const metadata = user.user_metadata ?? {};
  const pick = (...values: unknown[]) =>
    values.find((value): value is string => typeof value === 'string' && !!value.trim())?.trim() ??
    '';
  const first = pick(
    profile.firstName,
    profile.first_name,
    metadata.firstName,
    metadata.first_name,
  );
  const last = pick(
    profile.lastName,
    profile.surname,
    profile.last_name,
    metadata.lastName,
    metadata.surname,
  );
  return {
    id: user.id,
    name: `${first} ${last}`.trim(),
    role: String(c.get('userRole') ?? 'admin'),
  };
}

/** `no-client` is what the client picker sends when nothing is selected. */
function pinnedClient(clientId: unknown): string | null {
  return typeof clientId === 'string' && clientId.trim() && clientId !== 'no-client'
    ? clientId.trim()
    : null;
}

function conversationOf(history: unknown, message?: string): VascoMessage[] {
  const turns: VascoMessage[] = [];
  if (Array.isArray(history)) {
    for (const entry of history) {
      const role = (entry as { role?: unknown })?.role;
      const content = (entry as { content?: unknown })?.content;
      if (
        (role === 'user' || role === 'assistant') &&
        typeof content === 'string' &&
        content.trim()
      ) {
        turns.push({ role, content });
      }
    }
  }
  if (message) turns.push({ role: 'user', content: message });
  return turns;
}

/**
 * Save one exchange to the asker's history.
 *
 * The uuid tail makes the key unique; `Date.now()` alone is
 * millisecond-resolution. It goes AFTER the timestamp deliberately — the
 * history read orders by key descending, so the fixed-width millisecond value
 * still decides the order and the uuid only breaks ties.
 */
async function recordExchange(
  userId: string,
  query: string,
  reply: string,
  clientId: string | null,
): Promise<string> {
  const conversationKey = `ai_intelligence:${userId}:conversation:${Date.now()}:${crypto.randomUUID()}`;
  await getSupabase()
    .from('kv_store_91ed8379')
    .insert({
      key: conversationKey,
      value: { query, reply, clientId, timestamp: new Date().toISOString(), userId },
    });
  return conversationKey;
}

/**
 * POST /chat - Ask Vasco and get the whole answer back
 */
app.post('/chat', requireAdmin, aiUsageLimit({ surface: 'ai-intelligence' }), async (c) => {
  try {
    const user = c.get('user') as { id: string };
    const body = await c.req.json();
    const { message, clientId, conversationHistory } = body;

    if (!message || typeof message !== 'string') {
      return c.json({ error: 'Invalid message' }, 400);
    }

    const pinned = pinnedClient(clientId);
    const prepared = await prepareTeamTurn({
      staff: staffMember(c),
      messages: conversationOf(conversationHistory, message),
      pinnedClientId: pinned,
    });
    const result = await collectVascoTurn(await openVascoTurn(prepared.request));
    const reply = result.text || 'I could not put an answer together just now. Please try again.';

    const conversationId = await recordExchange(user.id, message, reply, pinned);
    return c.json({ reply, conversationId });
  } catch (error: unknown) {
    if (error instanceof VascoEngineError) {
      return c.json({ error: error.message }, error.status);
    }
    log.error('Error in /chat endpoint:', {
      name: error instanceof Error ? error.name : undefined,
      message: getErrMsg(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return c.json({ error: 'Failed to process request', details: getErrMsg(error) }, 500);
  }
});

const StreamChatSchema = z.object({
  messages: z
    .array(z.object({ role: z.string().max(20), content: z.string().max(20_000) }))
    .min(1)
    .max(60),
  clientId: z.string().max(100).nullish(),
  sessionId: z.string().max(200).nullish(),
});

/**
 * POST /chat/stream - Ask Vasco and read the answer as it is written
 *
 * The same event stream the portal and the website use: `status` while Vasco
 * looks something up, `chunk` as the answer arrives, then `done`.
 */
app.post(
  '/chat/stream',
  requireAdmin,
  aiUsageLimit({ surface: 'ai-intelligence' }),
  validateBody(StreamChatSchema),
  async (c) => {
    try {
      const user = c.get('user') as { id: string };
      const { messages, clientId } = validatedBody(c, StreamChatSchema);
      const conversation = conversationOf(messages);
      const question = [...conversation].reverse().find((turn) => turn.role === 'user')?.content;
      if (!question) return c.json({ error: 'Invalid message' }, 400);

      const pinned = pinnedClient(clientId);
      const prepared = await prepareTeamTurn({
        staff: staffMember(c),
        messages: conversation,
        pinnedClientId: pinned,
      });
      const turn = await openVascoTurn(prepared.request);

      const stream = vascoSseStream(turn, {
        onDone: async (result) => {
          log.info('Team turn answered', {
            model: result.model,
            lookups: result.toolsUsed,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
          });
          const citations = await articlesNamedIn(result.text);
          if (!result.text) return { citations };
          const conversationId = await recordExchange(user.id, question, result.text, pinned);
          return { conversationId, citations };
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          // Allow-list, not '*' — this stream carries client and practice data.
          ...corsResponseHeaders(c.req.header('origin')),
        },
      });
    } catch (error: unknown) {
      if (error instanceof VascoEngineError) {
        return c.json({ error: error.message }, error.status);
      }
      log.error('Error in /chat/stream endpoint:', { message: getErrMsg(error) });
      return c.json({ error: 'Failed to process request' }, 500);
    }
  },
);

/**
 * GET /history - Get conversation history
 */
app.get('/history', requireAdmin, async (c) => {
  try {
    const user = c.get('user') as { id: string };

    const { data, error } = await getSupabase()
      .from('kv_store_91ed8379')
      .select('*')
      .like('key', `ai_intelligence:${user.id}:conversation:%`)
      .order('key', { ascending: false })
      .limit(50);

    if (error) throw error;

    const messages = (data || []).map((item) => ({
      query: item.value.query,
      reply: item.value.reply,
      timestamp: item.value.timestamp,
      clientId: item.value.clientId,
    }));

    return c.json({ messages });
  } catch (error) {
    log.error('Error fetching history:', error);
    return c.json({ error: 'Failed to fetch history' }, 500);
  }
});

/**
 * DELETE /history - Clear conversation history
 */
app.delete('/history', requireAdmin, async (c) => {
  try {
    const user = c.get('user') as { id: string };

    // Delete all conversation history for this user
    const { error } = await getSupabase()
      .from('kv_store_91ed8379')
      .delete()
      .like('key', `ai_intelligence:${user.id}:conversation:%`);

    if (error) throw error;

    return c.json({ success: true });
  } catch (error) {
    log.error('Error clearing history:', error);
    return c.json({ error: 'Failed to clear history' }, 500);
  }
});

/**
 * POST /search-clients - Search for clients
 *
 * NOT metered by aiUsageLimit: this is a KV text search with no model call.
 * Since requireAdmin started setting `userId`, it shared the `/chat` per-user
 * burst cap (20 per 5 minutes), and the debounced search in the RoA client
 * picker spent one per keystroke pause, so a few client lookups locked the
 * super admin out of search and chat for ten minutes.
 */
app.post('/search-clients', requireAdmin, async (c) => {
  try {
    const body = await c.req.json();
    const { searchTerm } = body;

    if (!searchTerm || searchTerm.length < 2) {
      return c.json({ clients: [] });
    }

    const clients = await searchClients(searchTerm);
    return c.json({ clients });
  } catch (error) {
    log.error('Error searching clients:', error);
    return c.json({ error: 'Failed to search clients' }, 500);
  }
});

export default app;
