/**
 * ****************************************************************************
 * NOTES ROUTES
 * ****************************************************************************
 *
 * VERSION: 1.0.0
 *
 * CRUD endpoints for personnel notes with optional client linking
 * and convert-to-task functionality.
 *
 * KV key patterns:
 *   note:{noteId}                      — individual note data
 *   notes:personnel:{personnelId}      — array of note IDs per personnel
 *   notes:client:{clientId}            — array of note IDs linked to a client
 *
 * §4.2 — Thin route handlers delegating to inline service logic
 * §5.4 — KV store conventions with deterministic key naming
 * §12.2 — All routes require admin authentication
 * ****************************************************************************
 */

import { Hono, type Context } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { asyncHandler } from './error.middleware.ts';
import { requireAdmin } from './auth-mw.ts';
import { withheldNumbers } from './withheld-numbers.ts';
import { notText } from './shared-validation-utils.ts';
import { aiUsageLimit } from './ai-usage-limit.ts';
import * as kv from './kv_store.tsx';
import { PermissionsService } from './personnel-permissions-service.ts';
import { linkNewTask } from './repositories/task-activity.ts';
import { assignmentChange, defaultOwner } from './task-assignments.ts';
import { requireTaskPermission } from './task-permission.ts';

const app = new Hono();
const log = createModuleLogger('notes');

// All note routes require admin authentication
app.use('*', requireAdmin);

// ============================================================================
// HELPERS
// ============================================================================

function noteKey(id: string): string {
  return `note:${id}`;
}

function personnelIndexKey(personnelId: string): string {
  return `notes:personnel:${personnelId}`;
}

function clientIndexKey(clientId: string): string {
  return `notes:client:${clientId}`;
}

interface KvNote {
  id: string;
  title: string;
  content: string;
  summary?: string | null;
  personnelId: string;
  personnelName: string;
  clientId?: string | null;
  clientName?: string | null;
  tags: string[];
  color: string;
  isPinned: boolean;
  isArchived: boolean;
  convertedToTaskId?: string | null;
  createdAt: string;
  updatedAt: string;
  /** Last change to what the note says or belongs to; a pin or a summary is not one. */
  editedAt?: string;
  /** The open editor that made it, so that editor may go on saving. */
  editorId?: string;
}

/**
 * The note this request names, for its author and for a super admin. One about a client is
 * also for everybody who works with clients, because the client's file shows it. To anybody
 * else it is not there.
 */
async function noteFor(c: Context): Promise<KvNote | null> {
  const note = (await kv.get(noteKey(c.req.param('id')!))) as KvNote | null;
  const userId: string = c.get('userId');
  if (!note || note.personnelId === userId) return note;
  const open =
    ['super_admin', 'super-admin'].includes(c.get('userRole')) ||
    (!!note.clientId && (await PermissionsService.hasModuleAccess(userId, 'clients')));
  return open ? note : null;
}

/** Notes saved before `editedAt` existed count from their last update. */
const editedAtOf = (note: KvNote) => note.editedAt ?? note.updatedAt;
const words = (note: KvNote) =>
  JSON.stringify([note.title, note.content, note.tags, note.color, note.clientId ?? null]);

/**
 * The ids on one of the lists above. A change reads every list it has to change before it
 * writes anything: one that cannot be read then leaves everything as it was.
 */
const listed = async (list: string): Promise<string[]> => (await kv.get(list)) || [];
const without = (ids: string[], id: string) => ids.filter((other) => other !== id);

/** Stores the note only while it is still the one that was read. */
const saveIfUnchanged = (note: KvNote, read: KvNote) =>
  kv.setIfFieldEquals(noteKey(read.id), note, 'updatedAt', read.updatedAt);

// ============================================================================
// GET /notes — The caller's own notes
// ============================================================================

app.get(
  '/',
  asyncHandler(async (c) => {
    const personnelId: string = c.get('userId');

    log.info('Fetching notes for personnel', { personnelId });

    const noteIds: string[] = (await kv.get(personnelIndexKey(personnelId))) || [];

    if (noteIds.length === 0) {
      return c.json({ notes: [] });
    }

    const noteKeysArr = noteIds.map(noteKey);
    const notes: KvNote[] = (await kv.mget(noteKeysArr)).filter(Boolean) as KvNote[];

    // Sort: pinned first, then by updatedAt descending
    notes.sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

    return c.json({ notes });
  }),
);

// ============================================================================
// GET /notes/client/:clientId — List notes linked to a specific client
// ============================================================================

app.get(
  '/client/:clientId',
  asyncHandler(async (c) => {
    const clientId = c.req.param('clientId')!;

    log.info('Fetching notes for client', { clientId });

    const noteIds: string[] = (await kv.get(clientIndexKey(clientId))) || [];

    if (noteIds.length === 0) {
      return c.json({ notes: [] });
    }

    const noteKeysArr = noteIds.map(noteKey);
    const notes: KvNote[] = (await kv.mget(noteKeysArr)).filter(Boolean) as KvNote[];

    // Filter out archived, sort by updatedAt descending
    const visible = notes
      .filter((n) => !n.isArchived)
      .sort((a, b) => {
        if (a.isPinned && !b.isPinned) return -1;
        if (!a.isPinned && b.isPinned) return 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });

    return c.json({ notes: visible });
  }),
);

// ============================================================================
// GET /notes/:id — Get a single note
// ============================================================================

app.get(
  '/:id',
  asyncHandler(async (c) => {
    const note = await noteFor(c);

    if (!note) {
      return c.json({ error: 'Note not found' }, 404);
    }

    return c.json({ note });
  }),
);

// ============================================================================
// POST /notes — Create a note
// ============================================================================

app.post(
  '/',
  asyncHandler(async (c) => {
    const body = await c.req.json();
    const { title, content, personnelName, clientId, clientName, tags, color } = body;
    const personnelId: string = c.get('userId');

    if (!title || typeof title !== 'string' || title.trim().length === 0) {
      return c.json({ error: 'title is required' }, 400);
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    const note: KvNote = {
      id,
      title: title.trim(),
      content: content || '',
      personnelId,
      personnelName: personnelName || 'Unknown',
      clientId: clientId || null,
      clientName: clientName || null,
      tags: Array.isArray(tags) ? tags : [],
      color: color || 'default',
      isPinned: false,
      isArchived: false,
      convertedToTaskId: null,
      createdAt: now,
      updatedAt: now,
    };

    const ownNotes = await listed(personnelIndexKey(personnelId));
    const clientNotes = clientId ? await listed(clientIndexKey(clientId)) : [];

    await Promise.all([
      kv.set(noteKey(id), note),
      kv.set(personnelIndexKey(personnelId), [id, ...ownNotes]),
      clientId && kv.set(clientIndexKey(clientId), [id, ...clientNotes]),
    ]);

    log.info('Note created', { id, personnelId, clientId: clientId || 'none' });
    return c.json({ note }, 201);
  }),
);

// ============================================================================
// PUT /notes/:id — Update a note
// ============================================================================

app.put(
  '/:id',
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    const body = await c.req.json();
    const wrong = notText(body, 'title', 'content');
    if (wrong) return c.json({ error: wrong }, 400);
    const existing = await noteFor(c);

    if (!existing) {
      return c.json({ error: 'Note not found' }, 404);
    }

    // An editor saves the whole note, so one that has not seen the last change would undo it.
    const { opened } = body as { opened?: { editedAt: string; editorId: string } };
    if (
      opened &&
      opened.editedAt !== editedAtOf(existing) &&
      opened.editorId !== existing.editorId
    ) {
      return c.json(
        {
          error:
            'This note was changed somewhere else after you opened it, so your version was not saved. Copy your text, then reopen the note to see the newer version.',
        },
        409,
      );
    }

    const now = new Date().toISOString();
    const oldClientId = existing.clientId;
    const newClientId = body.clientId !== undefined ? body.clientId || null : existing.clientId;

    const updated: KvNote = {
      ...existing,
      title: body.title?.trim() ?? existing.title,
      content: body.content ?? existing.content,
      // Task conversion prefers the summary. A changed body invalidates it even
      // when an older editor does not explicitly send summary: null.
      summary:
        body.content != null && body.content !== existing.content
          ? null
          : body.summary !== undefined
            ? body.summary
            : existing.summary,
      clientId: newClientId,
      clientName: body.clientName !== undefined ? body.clientName : existing.clientName,
      tags: body.tags !== undefined ? body.tags : existing.tags,
      color: body.color !== undefined ? body.color : existing.color,
      isPinned: body.isPinned !== undefined ? body.isPinned : existing.isPinned,
      isArchived: body.isArchived !== undefined ? body.isArchived : existing.isArchived,
      updatedAt: now,
    };
    const edited = words(updated) !== words(existing);
    updated.editedAt = edited ? now : editedAtOf(existing);
    if (edited) updated.editorId = opened?.editorId;

    const moved = oldClientId !== newClientId;
    const leaves = moved && oldClientId ? await listed(clientIndexKey(oldClientId)) : [];
    const joins = moved && newClientId ? await listed(clientIndexKey(newClientId)) : [];

    // A delayed autosave must never re-create a deleted note or relink it to a client.
    if (!(await saveIfUnchanged(updated, existing))) {
      return c.json(
        { error: 'Note changed or was deleted during save. Review before retrying.' },
        409,
      );
    }
    if (moved) {
      await Promise.all([
        oldClientId && kv.set(clientIndexKey(oldClientId), without(leaves, id)),
        newClientId && kv.set(clientIndexKey(newClientId), [id, ...without(joins, id)]),
      ]);
    }

    log.info('Note updated', { id });
    return c.json({ note: updated });
  }),
);

// ============================================================================
// DELETE /notes/:id — Delete a note permanently
// ============================================================================

app.delete(
  '/:id',
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    const existing = await noteFor(c);

    if (!existing) {
      return c.json({ error: 'Note not found' }, 404);
    }

    const { personnelId, clientId } = existing;
    const ownNotes = await listed(personnelIndexKey(personnelId));
    const clientNotes = clientId ? await listed(clientIndexKey(clientId)) : [];

    await Promise.all([
      kv.del(noteKey(id)),
      kv.set(personnelIndexKey(personnelId), without(ownNotes, id)),
      clientId && kv.set(clientIndexKey(clientId), without(clientNotes, id)),
    ]);

    log.info('Note deleted', { id, personnelId });
    return c.json({ success: true });
  }),
);

// ============================================================================
// POST /notes/:id/summarise — AI-powered summarisation of note content
// Must be registered before /:id to prevent path collisions (§14.2)
// ============================================================================

app.post(
  '/:id/summarise',
  // The one endpoint in this router that calls a model; the rest is note CRUD,
  // which is why the guard is here rather than on the whole prefix.
  aiUsageLimit({ surface: 'notes-summarise' }),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    const existing = await noteFor(c);

    if (!existing) {
      return c.json({ success: false, error: 'Note not found' }, 404);
    }

    if (!existing.content || !existing.content.trim()) {
      return c.json({ success: false, error: 'Note has no content to summarise' }, 400);
    }

    const apiKey = Deno.env.get('OPENAI_API_KEY');
    if (!apiKey) {
      log.error('OPENAI_API_KEY not configured for summarisation');
      return c.json({ success: false, error: 'AI summarisation is not configured' }, 500);
    }

    log.info('Summarising note', { id, contentLength: existing.content.length });

    const numbers = withheldNumbers();
    const question = numbers.hide(
      `Please summarise and organise the following note titled "${existing.title}":\n\n${existing.content}`,
    );

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          store: false,
          messages: [
            {
              role: 'system',
              content:
                numbers.explain(`You are a professional assistant for a wealth management platform. Your task is to summarise and organise notes taken by financial advisors.

Rules:
- Produce a clear, well-structured summary in markdown format
- Organise the content into logical sections with headings if the note covers multiple topics
- Extract and highlight any action items, deadlines, or follow-ups as a checklist
- Preserve all important details, names, figures, and dates
- Use bullet points for clarity
- Keep the tone professional and concise
- If the note appears to be a voice transcription, clean up any verbal artifacts (ums, ahs, repetitions) while preserving meaning
- Output ONLY the summary — no preamble or meta-commentary`),
            },
            { role: 'user', content: question },
          ],
          temperature: 0.3,
          max_tokens: 2000,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        log.error('OpenAI API error during summarisation', {
          status: response.status,
          body: errorBody.substring(0, 500),
        });
        return c.json(
          {
            success: false,
            error: `AI summarisation failed (${response.status}). Please try again.`,
          },
          502,
        );
      }

      const result = await response.json();
      const summary = numbers.putBack(result.choices?.[0]?.message?.content?.trim() || '');

      if (!summary) {
        return c.json(
          {
            success: false,
            error: 'AI returned an empty summary. Please try again.',
          },
          502,
        );
      }

      // Persist the summary on the note
      const now = new Date().toISOString();
      const updated: KvNote = {
        ...existing,
        summary,
        updatedAt: now,
        editedAt: editedAtOf(existing),
      };

      // Generation may take seconds. A blind upsert here could undo edits or
      // recreate a deleted note. Check the version in the write itself.
      if (!(await saveIfUnchanged(updated, existing))) {
        return c.json(
          {
            success: false,
            error: 'The note changed or was deleted. Reopen it before generating a new summary.',
          },
          409,
        );
      }

      log.info('Note summarised successfully', { id, summaryLength: summary.length });
      return c.json({ success: true, summary, note: updated });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      log.error('Summarisation error', { id, error: msg });
      return c.json(
        {
          success: false,
          error: `Summarisation failed: ${msg}`,
        },
        500,
      );
    }
  }),
);

// ============================================================================
// POST /notes/:id/convert-to-task — Convert a note into a to-do task
// ============================================================================

app.post(
  '/:id/convert-to-task',
  requireTaskPermission('create'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    const existing = await noteFor(c);

    if (!existing) {
      return c.json({ error: 'Note not found' }, 404);
    }

    if (existing.convertedToTaskId) {
      return c.json(
        { error: 'Note has already been converted to a task', taskId: existing.convertedToTaskId },
        400,
      );
    }

    // Create the task — prefer AI summary over raw content for the description
    const taskId = crypto.randomUUID();
    const now = new Date().toISOString();
    const taskDescription = existing.summary?.trim() || existing.content;
    // Whoever makes the task owns it, and reviews it as the person who assigned it.
    const actor = c.get('userId');
    const assignment = await assignmentChange(
      { assignee_id: await defaultOwner(actor) },
      actor,
      now,
    );
    if ('error' in assignment) return c.json({ error: assignment.error }, assignment.status);

    const task = {
      id: taskId,
      title: existing.title,
      description: taskDescription,
      status: 'new',
      priority: 'medium',
      reminder_frequency: null,
      is_template: false,
      due_date: null,
      ...assignment.fields,
      tags: [...existing.tags, 'from-note'],
      category: existing.clientId ? 'client' : 'internal',
      created_by: actor,
      source: { kind: 'note', ref: id },
      created_at: now,
      updated_at: now,
      completed_at: null,
      sort_order: 0,
    };

    const updated: KvNote = {
      ...existing,
      convertedToTaskId: taskId,
      updatedAt: now,
      editedAt: editedAtOf(existing),
    };

    // The note first: two presses at the same moment made two tasks.
    if (!(await saveIfUnchanged(updated, existing))) {
      return c.json(
        { error: 'The note changed or has just been converted. Reopen it before trying again.' },
        409,
      );
    }
    try {
      await kv.set(`task:${taskId}`, task);
    } catch (error) {
      await saveIfUnchanged(existing, updated);
      throw error;
    }
    if (existing.clientId) await linkNewTask(taskId, now, actor, existing.clientId);

    log.info('Note converted to task', { noteId: id, taskId });
    return c.json({ success: true, taskId, note: updated });
  }),
);

export default app;
