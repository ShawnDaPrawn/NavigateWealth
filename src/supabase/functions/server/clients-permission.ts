/** Who may see which client a task or a submission is about. */
import type { Context, MiddlewareHandler } from 'npm:hono';
import type { ClientAccessCaller } from './client-access.ts';
import { mayViewClients } from './task-client.ts';

export const callerOf = (c: Context): ClientAccessCaller => ({
  id: c.get('userId'),
  role: c.get('userRole'),
});

export const requireClients: MiddlewareHandler = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  if (!(await mayViewClients(callerOf(c)))) {
    return c.json({ error: 'You need permission to view clients.' }, 403);
  }
  await next();
};
