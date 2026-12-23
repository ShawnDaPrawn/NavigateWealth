import { Hono, type Context, type MiddlewareHandler } from 'npm:hono';
import { z } from 'npm:zod@4.6.5';
import { canAccessClient } from './client-access.ts';
import { asyncHandler } from './error.middleware.ts';
import {
  boardClientLinks,
  clientCandidatePages,
  currentLink,
  linkedTasks,
  setClient,
} from './repositories/task-activity.ts';
import { tasks } from './repositories/tasks-repository.ts';
import { UUID_REGEX } from './shared-validation-utils.ts';
import { label, mayViewClients, openClient } from './task-client.ts';
import { requireTaskPermission } from './task-permission.ts';
import { body, validateBody } from './validate.ts';

// Mounted after requireAdmin on the tasks router. Only these endpoints require Clients access.
const app = new Hono();
const search = z.object({ q: z.string().trim().min(2).max(100).toLowerCase() });
const clientIdSchema = z.string().regex(UUID_REGEX).toLowerCase();
const taskIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const change = z.object({
  clientId: clientIdSchema.nullable(),
  expectedRevision: z
    .string()
    .regex(/^\d{1,19}$/)
    .nullable(),
  expectedCreatedAt: z.string().min(1).max(80),
});
const caller = (c: Context) => ({ id: c.get('userId'), role: c.get('userRole') });
const requireClients: MiddlewareHandler = async (c, next) => {
  if (!(await mayViewClients(caller(c)))) {
    return c.json({ error: 'You need permission to view clients.' }, 403);
  }
  await next();
};

async function availableClient(c: Context, id: string) {
  const client = await openClient(caller(c), id);
  return client && label(client, client.profile?.clientNumber);
}

app.post(
  '/client-options',
  requireTaskPermission('edit'),
  requireClients,
  validateBody(search),
  asyncHandler(async (c) => {
    const { q } = body(c, search);
    const matches = (client: ReturnType<typeof label>) =>
      client && [client.name, client.reference].some((s) => s?.toLowerCase().includes(q));
    const clients = new Map<string, NonNullable<ReturnType<typeof label>>>();
    for await (const page of clientCandidatePages()) {
      const hits = page.filter((row) => matches(label(row, row.clientNumber)));
      for (let i = 0; i < hits.length; i += 5) {
        const batch = await Promise.all(
          hits.slice(i, i + 5).map((row) => availableClient(c, row.id)),
        );
        for (const client of batch) {
          if (!client || !matches(client) || clients.has(client.id)) continue;
          if (clients.size === 20) return c.json({ clients: [...clients.values()], more: true });
          clients.set(client.id, client);
        }
      }
    }
    return c.json({ clients: [...clients.values()], more: false });
  }),
);

app.get(
  '/for-client/:id',
  requireTaskPermission('view'),
  requireClients,
  asyncHandler(async (c) => {
    const id = clientIdSchema.safeParse(c.req.param('id'));
    if (!id.success || !(await availableClient(c, id.data)))
      return c.json({ error: 'Client unavailable.' }, 404);
    const rows = await linkedTasks(id.data);
    return c.json({
      tasks: rows
        .slice(0, 50)
        .map(({ id, title, status }) => ({ id, title, status: status ?? 'new' })),
      more: rows.length > 50,
    });
  }),
);

const BOARD_LINKS = 500;

// The client named on each board card. A client the viewer may not open is left out.
app.get(
  '/board-clients',
  requireTaskPermission('view'),
  requireClients,
  asyncHandler(async (c) => {
    const rows = await boardClientLinks();
    const links = rows.slice(0, BOARD_LINKS);
    const ids = [...new Set(links.map((row) => row.clientId))];
    const named = new Map<string, NonNullable<ReturnType<typeof label>>>();
    for (let i = 0; i < ids.length; i += 5) {
      const batch = ids.slice(i, i + 5);
      const found = await Promise.all(batch.map((id) => availableClient(c, id)));
      found.forEach((client, n) => client && named.set(batch[n], client));
    }
    return c.json({
      links: links.flatMap(({ id, clientId }) => {
        const client = named.get(clientId);
        return client ? [{ taskId: id, client }] : [];
      }),
      more: rows.length > BOARD_LINKS,
    });
  }),
);

app.get(
  '/:id/client',
  requireTaskPermission('view'),
  requireClients,
  asyncHandler(async (c) => {
    const id = taskIdSchema.safeParse(c.req.param('id')).data;
    if (!id || (await tasks.get(id))?.id !== id) return c.json({ error: 'Task unavailable.' }, 404);
    const link = await currentLink(id);
    const client = link?.clientId ? await availableClient(c, link.clientId) : null;
    return c.json({
      client,
      unavailable: !!link?.clientId && !client,
      revision: link?.revision ?? null,
    });
  }),
);

app.post(
  '/:id/client',
  requireTaskPermission('edit'),
  requireClients,
  validateBody(change),
  asyncHandler(async (c) => {
    const id = taskIdSchema.safeParse(c.req.param('id')).data;
    const { clientId, expectedCreatedAt, expectedRevision } = body(c, change);
    const task = id ? await tasks.get(id) : null;
    if (!id || task?.id !== id) return c.json({ error: 'Task unavailable.' }, 404);
    const conflict = () => c.json({ error: 'Refresh the task before changing its client.' }, 409);
    if (
      (task.created_at ?? task.createdAt) !== expectedCreatedAt ||
      (task.is_template ?? task.isTemplate) ||
      !['new', 'in_progress', 'waiting_client', 'waiting_provider', 'blocked'].includes(
        task.status ?? 'new',
      )
    )
      return conflict();
    const link = await currentLink(id);
    if ((link?.revision ?? null) !== expectedRevision) return conflict();
    if (
      (link?.clientId && !(await canAccessClient(c, link.clientId))) ||
      (clientId && !(await availableClient(c, clientId)))
    )
      return c.json({ error: 'Client unavailable.' }, 404);
    if (!(await setClient(id, expectedCreatedAt, c.get('userId'), clientId, expectedRevision)))
      return conflict();
    return c.json({ success: true });
  }),
);

export default app;
