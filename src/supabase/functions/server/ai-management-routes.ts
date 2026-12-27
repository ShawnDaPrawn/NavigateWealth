/**
 * AI Management Routes — Admin AI Agent Control Plane
 *
 * Thin route dispatcher for the AI Management admin module.
 * Business logic lives in ai-management-service.ts and kb-service.ts.
 *
 * All routes require admin authentication.
 *
 * Routes:
 *   GET    /agents       — List all registered agents
 *   GET    /agents/:id   — Get a single agent config
 *   GET    /kb/stats     — Knowledge base summary stats
 *   GET    /kb           — List all KB entries
 *   POST   /kb           — Create a new KB entry
 *   GET    /kb/:id       — Get a single KB entry
 *   PUT    /kb/:id       — Update a KB entry
 *   POST   /kb/:id/refresh — Re-fetch a linked web page now
 *   DELETE /kb/:id       — Delete a KB entry
 *
 * Guidelines: §4.2 (thin dispatcher pattern), §14.2 (static before parameterised)
 */

import { Hono } from 'npm:hono';
import { requireAdmin } from './auth-mw.ts';
import { aiUsageLimit } from './ai-usage-limit.ts';
import { asyncHandler } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getAllAgents, getAgent } from './ai-management-service.ts';
import * as kbService from './kb-service.ts';
import * as promptService from './prompt-service.ts';
import { removeKnowledgeEntryFromIndex, syncKnowledgeEntry } from './vasco-rag-service.ts';
import { fetchErrorMessage, fetchForEntry, refreshLinkEntry } from './kb-link-service.ts';
import { validateLinkUrl } from './kb-link-fetcher.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { resolvePreferredModel } from './ai-model-config.ts';
import { SURFACE_MODEL, describeSurfaces } from './vasco-surfaces.ts';
import { libraryOfScope } from '../../../shared/vasco-libraries.ts';

const app = new Hono();
const log = createModuleLogger('ai-management-routes');

/**
 * What the admin is told about the entry's place in Vasco's knowledge index
 * after a write. `indexed: true` means Vasco can retrieve it right now; a
 * failure (embedding API down, key missing) is reported rather than thrown so
 * the entry itself is never lost — the Knowledge tab offers a rebuild.
 */
interface KnowledgeIndexOutcome {
  indexed: boolean;
  chunkCount: number;
  error?: string;
}

async function syncEntryToIndex(entry: kbService.KBEntry): Promise<KnowledgeIndexOutcome> {
  try {
    return await syncKnowledgeEntry(entry);
  } catch (err) {
    const message = getErrMsg(err);
    log.error('KB entry saved but could not be indexed for Vasco', {
      id: entry.id,
      error: message,
    });
    return { indexed: false, chunkCount: 0, error: message };
  }
}

/**
 * Longest text one entry may hold. Reference documents (handbooks) and
 * linked pages get the long allowance — about 650,000 characters, the most the
 * index keeps for one source; the admin UI splits a longer upload into parts.
 */
const MAX_CONTENT_CHARS = 100_000;
const MAX_LONG_CONTENT_CHARS = 650_000;
const REFRESH_INTERVAL_CHOICES = [0, 1, 7, 30, 90, 365];

function contentLimitFor(type: kbService.KBEntryType | undefined): number {
  return type === 'reference' || type === 'link' ? MAX_LONG_CONTENT_CHARS : MAX_CONTENT_CHARS;
}

/**
 * Keep only the fields an admin may set. The server-owned link state
 * (lastFetchedAt, fetchStatus…) and identity fields are never taken from a body.
 */
function pickEditableFields(body: Record<string, unknown>): kbService.UpdateKBInput {
  const out: kbService.UpdateKBInput = {};
  if (typeof body.title === 'string') out.title = body.title.trim();
  if (typeof body.type === 'string') out.type = body.type as kbService.KBEntryType;
  if (typeof body.content === 'string') out.content = body.content;
  if (typeof body.question === 'string') out.question = body.question;
  if (typeof body.answer === 'string') out.answer = body.answer;
  if (typeof body.category === 'string') out.category = body.category;
  if (Array.isArray(body.tags))
    out.tags = body.tags.filter((t): t is string => typeof t === 'string');
  if (body.agentScope === 'all') out.agentScope = 'all';
  else if (Array.isArray(body.agentScope)) {
    out.agentScope = body.agentScope.filter((a): a is string => typeof a === 'string');
  }
  if (typeof body.priority === 'number') out.priority = body.priority;
  if (body.status === 'draft' || body.status === 'active' || body.status === 'archived') {
    out.status = body.status;
  }
  if (typeof body.sourceUrl === 'string') out.sourceUrl = body.sourceUrl.trim();
  if (typeof body.refreshIntervalDays === 'number')
    out.refreshIntervalDays = body.refreshIntervalDays;
  if (typeof body.sourceFileName === 'string')
    out.sourceFileName = body.sourceFileName.slice(0, 255);
  return out;
}

/** Validation shared by create and update; null when the merged entry is fine. */
function validateEntryShape(e: kbService.UpdateKBInput): string | null {
  if (!e.type || !kbService.KB_ENTRY_TYPES.includes(e.type)) {
    return `type must be one of: ${kbService.KB_ENTRY_TYPES.join(', ')}`;
  }
  if (e.type === 'qa' && (!e.question || !e.answer)) {
    return 'Q&A type requires question and answer fields';
  }
  if (e.type === 'link') {
    if (!e.sourceUrl) return 'A linked web page needs its web address (sourceUrl)';
    if (
      e.refreshIntervalDays !== undefined &&
      !REFRESH_INTERVAL_CHOICES.includes(e.refreshIntervalDays)
    ) {
      return `refreshIntervalDays must be one of: ${REFRESH_INTERVAL_CHOICES.join(', ')}`;
    }
  } else if (e.type !== 'qa' && !e.content) {
    return 'content is required for non-Q&A entry types';
  }
  const limit = contentLimitFor(e.type);
  if ((e.content?.length ?? 0) > limit) {
    return `content is too long: ${e.content!.length.toLocaleString('en-ZA')} characters, the most one entry can hold is ${limit.toLocaleString('en-ZA')}. Split it into parts.`;
  }
  return null;
}

// Apply admin middleware to all routes
app.use('*', requireAdmin);

// Root handler
app.get('/', (c) => c.json({ service: 'ai-management', status: 'active' }));

// ============================================================================
// AGENT REGISTRY
// ============================================================================

/**
 * GET /agents — List all registered AI agents
 */
app.get(
  '/agents',
  asyncHandler(async (c) => {
    const agents = await getAllAgents();
    return c.json({ agents });
  }),
);

/**
 * GET /agents/:id — Get a single agent config
 */
app.get(
  '/agents/:id',
  asyncHandler(async (c) => {
    const { id } = c.req.param();
    const agent = await getAgent(id);

    if (!agent) {
      return c.json({ error: `Agent '${id}' not found` }, 404);
    }

    return c.json({ agent });
  }),
);

// ============================================================================
// SURFACES — the three places Vasco appears
// ============================================================================

/**
 * GET /surfaces — what each Vasco surface is, what it can read, the model it
 * is actually answering with, and how much material each library holds.
 *
 * The model is resolved the same way a conversation resolves it, so what this
 * shows is what a person would get, not a label typed into a config.
 */
app.get(
  '/surfaces',
  asyncHandler(async (c) => {
    const descriptions = describeSurfaces();
    const [models, entries] = await Promise.all([
      Promise.all(
        descriptions.map((surface) =>
          resolvePreferredModel(SURFACE_MODEL[surface.id].preferences, surface.modelSetting).catch(
            () => null,
          ),
        ),
      ),
      kbService.getAllEntries().catch(() => []),
    ]);

    const libraries = { general: 0, advanced: 0, team: 0 };
    for (const entry of entries) {
      if (entry.status === 'active') libraries[libraryOfScope(entry.agentScope)] += 1;
    }

    return c.json({
      configured: !!Deno.env.get('OPENAI_API_KEY'),
      surfaces: descriptions.map((surface, index) => ({ ...surface, model: models[index] })),
      libraries,
    });
  }),
);

// ============================================================================
// KNOWLEDGE BASE — Static routes first (§14.2)
// ============================================================================

/**
 * GET /kb/stats — Knowledge base summary stats
 */
app.get(
  '/kb/stats',
  asyncHandler(async (c) => {
    const stats = await kbService.getStats();
    return c.json({ stats });
  }),
);

/**
 * GET /kb — List all KB entries
 */
app.get(
  '/kb',
  asyncHandler(async (c) => {
    const entries = await kbService.getAllEntries();
    return c.json({ entries });
  }),
);

/**
 * POST /kb — Create a new KB entry
 */
app.post(
  '/kb',
  // Writing a KB entry re-embeds it through vasco-rag-service, which is a
  // paid OpenAI call. The rest of this router is configuration CRUD.
  aiUsageLimit({ surface: 'kb-embedding' }),
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string;
    const input = pickEditableFields((await c.req.json()) as Record<string, unknown>);

    if (!input.type) return c.json({ error: 'title and type are required' }, 400);
    const shapeError = validateEntryShape(input);
    if (shapeError) return c.json({ error: shapeError }, 400);

    // A linked page is fetched before anything is saved: an address that
    // cannot be read is reported now, not discovered by the assistant later.
    let linkState: kbService.KBLinkState | undefined;
    if (input.type === 'link') {
      try {
        input.sourceUrl = validateLinkUrl(input.sourceUrl!);
        const fetched = await fetchForEntry(input.sourceUrl);
        input.content = fetched.content;
        if (!input.title) input.title = fetched.pageTitle ?? new URL(input.sourceUrl).hostname;
        input.refreshIntervalDays ??= 30;
        linkState = fetched.state;
      } catch (err) {
        return c.json({ error: fetchErrorMessage(err), code: 'LINK_FETCH_FAILED' }, 422);
      }
    }

    if (!input.title) return c.json({ error: 'title and type are required' }, 400);

    const entry = await kbService.createEntry(
      {
        title: input.title,
        type: input.type,
        content: input.content ?? '',
        question: input.question,
        answer: input.answer,
        category: input.category ?? 'General',
        tags: input.tags ?? [],
        agentScope: input.agentScope ?? 'all',
        priority: input.priority ?? 5,
        status: input.status,
        sourceUrl: input.type === 'link' ? input.sourceUrl : undefined,
        refreshIntervalDays: input.type === 'link' ? input.refreshIntervalDays : undefined,
        sourceFileName: input.sourceFileName,
      },
      userId,
      linkState,
    );
    log.info('KB entry created via admin', { id: entry.id, userId, type: entry.type });
    // Live entries reach Vasco immediately; drafts are simply not indexed.
    const index = await syncEntryToIndex(entry);
    return c.json({ entry, index }, 201);
  }),
);

/**
 * GET /kb/:id — Get a single KB entry
 */
app.get(
  '/kb/:id',
  asyncHandler(async (c) => {
    const { id } = c.req.param();
    const entry = await kbService.getEntry(id);

    if (!entry) {
      return c.json({ error: `KB entry '${id}' not found` }, 404);
    }

    return c.json({ entry });
  }),
);

/**
 * PUT /kb/:id — Update a KB entry
 */
app.put(
  '/kb/:id',
  // Writing a KB entry re-embeds it through vasco-rag-service, which is a
  // paid OpenAI call. The rest of this router is configuration CRUD.
  aiUsageLimit({ surface: 'kb-embedding' }),
  asyncHandler(async (c) => {
    const { id } = c.req.param();
    const input = pickEditableFields((await c.req.json()) as Record<string, unknown>);

    const existing = await kbService.getEntry(id);
    if (!existing) {
      return c.json({ error: `KB entry '${id}' not found` }, 404);
    }
    const merged = { ...existing, ...input };
    if (merged.type === 'link' && input.content !== undefined && existing.type === 'link') {
      // A link's text is the fetched page; an edit cannot overwrite it.
      delete input.content;
      merged.content = existing.content;
    }
    const shapeError = validateEntryShape(merged);
    if (shapeError) return c.json({ error: shapeError }, 400);

    // Re-fetch when the address is new (or the entry has just become a link).
    let linkState: kbService.KBLinkState | undefined;
    if (
      merged.type === 'link' &&
      (existing.type !== 'link' || (input.sourceUrl && input.sourceUrl !== existing.sourceUrl))
    ) {
      try {
        input.sourceUrl = validateLinkUrl(merged.sourceUrl!);
        const fetched = await fetchForEntry(input.sourceUrl);
        input.content = fetched.content;
        input.refreshIntervalDays ??= existing.refreshIntervalDays ?? 30;
        linkState = fetched.state;
      } catch (err) {
        return c.json({ error: fetchErrorMessage(err), code: 'LINK_FETCH_FAILED' }, 422);
      }
    }

    const updated = await kbService.updateEntry(id, input, linkState);
    if (!updated) {
      return c.json({ error: `KB entry '${id}' not found` }, 404);
    }

    log.info('KB entry updated via admin', { id });
    // Re-embed live entries; archived/draft ones are removed from the index.
    // Unchanged text is a hash comparison, not an embedding call.
    const index = await syncEntryToIndex(updated);
    return c.json({ entry: updated, index });
  }),
);

/**
 * POST /kb/:id/refresh — Re-fetch a linked web page now. A failed fetch is
 * reported (and recorded on the entry) while the previous copy stays in use.
 */
app.post(
  '/kb/:id/refresh',
  aiUsageLimit({ surface: 'kb-embedding' }),
  asyncHandler(async (c) => {
    const { id } = c.req.param();
    const entry = await kbService.getEntry(id);
    if (!entry) return c.json({ error: `KB entry '${id}' not found` }, 404);
    if (entry.type !== 'link') {
      return c.json({ error: 'Only linked web pages can be refreshed' }, 400);
    }
    const result = await refreshLinkEntry(entry);
    return c.json({
      entry: result.entry,
      refresh: { ok: result.ok, changed: result.changed, error: result.error },
      index: result.index,
    });
  }),
);

/**
 * DELETE /kb/:id — Delete a KB entry
 */
app.delete(
  '/kb/:id',
  asyncHandler(async (c) => {
    const { id } = c.req.param();
    const deleted = await kbService.deleteEntry(id);

    if (!deleted) {
      return c.json({ error: `KB entry '${id}' not found` }, 404);
    }

    log.info('KB entry deleted via admin', { id });
    try {
      await removeKnowledgeEntryFromIndex(id);
    } catch (err) {
      // The entry is gone; a leftover vector is harmless noise until the next rebuild.
      log.warn('Deleted KB entry could not be removed from the index', {
        id,
        error: getErrMsg(err),
      });
    }
    return c.json({ success: true });
  }),
);

// ============================================================================
// PROMPTS (Phase 3)
// ============================================================================

const VALID_PROMPT_CONTEXTS: promptService.PromptContext[] = ['public', 'authenticated', 'admin'];

function parsePromptContext(raw: string): promptService.PromptContext | null {
  return VALID_PROMPT_CONTEXTS.includes(raw as promptService.PromptContext)
    ? (raw as promptService.PromptContext)
    : null;
}

app.get(
  '/prompts/:agentId/:context',
  asyncHandler(async (c) => {
    const { agentId, context } = c.req.param();
    const ctx = parsePromptContext(context);
    if (!ctx) return c.json({ error: 'Invalid context' }, 400);

    const [active, draft, versions] = await Promise.all([
      promptService.getActivePrompt(agentId, ctx),
      promptService.getDraftPrompt(agentId, ctx),
      promptService.listVersions(agentId, ctx),
    ]);

    return c.json({ active, draft, versions });
  }),
);

app.put(
  '/prompts/:agentId/:context/draft',
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string;
    const { agentId, context } = c.req.param();
    const ctx = parsePromptContext(context);
    if (!ctx) return c.json({ error: 'Invalid context' }, 400);

    const body = (await c.req.json()) as { prompt?: string; from?: string };
    if (!body.prompt || typeof body.prompt !== 'string') {
      return c.json({ error: 'prompt is required' }, 400);
    }

    // `from` is the text the editor started with; browsers loaded before it existed send none.
    if (typeof body.from === 'string') {
      const saved =
        (await promptService.getDraftPrompt(agentId, ctx)) ??
        (await promptService.getActivePrompt(agentId, ctx)) ??
        '';
      if (saved !== body.from && saved !== body.prompt) {
        return c.json(
          {
            error:
              'These instructions were changed after you opened them, so your version was not saved. Copy your text, then reload the page to see the newer version.',
          },
          409,
        );
      }
    }

    await promptService.setDraftPrompt(agentId, ctx, body.prompt);
    log.info('Prompt draft updated', { agentId, context: ctx, userId });
    return c.json({ success: true });
  }),
);

app.post(
  '/prompts/:agentId/:context/publish',
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string;
    const { agentId, context } = c.req.param();
    const ctx = parsePromptContext(context);
    if (!ctx) return c.json({ error: 'Invalid context' }, 400);

    const version = await promptService.publishDraft(agentId, ctx, userId);
    log.info('Prompt published', { agentId, context: ctx, userId, versionId: version.id });
    return c.json({ version });
  }),
);

app.get(
  '/prompts/:agentId/:context/versions',
  asyncHandler(async (c) => {
    const { agentId, context } = c.req.param();
    const ctx = parsePromptContext(context);
    if (!ctx) return c.json({ error: 'Invalid context' }, 400);

    const versions = await promptService.listVersions(agentId, ctx);
    return c.json({ versions });
  }),
);

app.post(
  '/prompts/:agentId/:context/rollback',
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string;
    const { agentId, context } = c.req.param();
    const ctx = parsePromptContext(context);
    if (!ctx) return c.json({ error: 'Invalid context' }, 400);

    const body = (await c.req.json()) as { versionId?: string };
    if (!body.versionId) return c.json({ error: 'versionId is required' }, 400);

    const version = await promptService.rollbackToVersion(agentId, ctx, body.versionId, userId);
    if (!version) return c.json({ error: 'version not found' }, 404);

    log.info('Prompt rolled back', {
      agentId,
      context: ctx,
      userId,
      toVersionId: body.versionId,
      newVersionId: version.id,
    });
    return c.json({ version });
  }),
);

/**
 * POST /prompts/:agentId/:context/seed — Seed active/draft if missing
 * Body: { seedPrompt: string }
 */
app.post(
  '/prompts/:agentId/:context/seed',
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string;
    const { agentId, context } = c.req.param();
    const ctx = parsePromptContext(context);
    if (!ctx) return c.json({ error: 'Invalid context' }, 400);

    const body = (await c.req.json()) as { seedPrompt?: string };
    if (!body.seedPrompt || typeof body.seedPrompt !== 'string') {
      return c.json({ error: 'seedPrompt is required' }, 400);
    }

    await promptService.ensureSeeded(agentId, ctx, body.seedPrompt);
    const [active, draft, versions] = await Promise.all([
      promptService.getActivePrompt(agentId, ctx),
      promptService.getDraftPrompt(agentId, ctx),
      promptService.listVersions(agentId, ctx),
    ]);

    log.info('Prompt seeded (if missing)', { agentId, context: ctx, userId });
    return c.json({ active, draft, versions });
  }),
);

export default app;
