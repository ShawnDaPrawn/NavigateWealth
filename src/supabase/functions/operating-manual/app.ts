import type { Context } from 'npm:hono';
import { z } from 'npm:zod@4.6.5';
import { requireAdmin, requireSuperAdmin } from '../server/auth-mw.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { appendRevision, readManual } from '../server/repositories/operating-manual.ts';
import { body, query, validateBody, validateQuery } from '../server/validate.ts';
import { options, validateSharing } from './service.ts';
import { list, write } from './validation.ts';

const prefix = '/operating-manual';
const skills = prefix + '/skills';
const manager = (c: Context) => ['super-admin', 'super_admin'].includes(c.get('userRole'));
const conflict = (c: Context) =>
  c.json({ error: 'This skill changed. Reopen it before saving.' }, 409);

export function createManualApp() {
  const app = createFunctionShell({
    service: 'operating-manual',
    prefix,
    version: '1.0.0',
    bodyLimitBytes: 128 * 1024,
    allowMethods: ['GET', 'POST'],
    logTag: '[MANUAL]',
  });
  app.use(prefix + '/*', requireAdmin);
  app.use(prefix + '/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  app.get(skills, validateQuery(list), async (c) => {
    const { q, offset } = query(c, list);
    return c.json(await readManual(manager(c), q, offset));
  });
  app.get(skills + '/options', requireSuperAdmin, async (c) => c.json(await options()));
  app.get(skills + '/:id', async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'Invalid skill' }, 400);
    const [row] = (await readManual(manager(c), '', 0, id.data)).items;
    return row ? c.json(row) : c.json({ error: 'Skill not found' }, 404);
  });
  app.post(skills, requireSuperAdmin, validateBody(write), async (c) => {
    const { id, version, state, skill } = body(c, write);
    const previous = id ? (await readManual(true, '', 0, id)).items[0] : null;
    if (id && previous?.version !== version) return conflict(c);
    if (state === 'suspended' && !previous?.publishedVersion)
      return c.json({ error: 'No published skill to suspend' }, 400);
    if (
      state === 'published' &&
      !(skill.category && skill.whenToUse && skill.steps.length && skill.completion)
    )
      return c.json(
        { error: 'Enter a category, when to use it, steps and completion criteria.' },
        400,
      );
    if (state !== 'suspended' && !(await validateSharing(skill)))
      return c.json({ error: 'Check the service and the selected agents’ access.' }, 400);
    // A suspension is a withdrawal only. Do not replace the content or audience.
    if (state === 'suspended' && previous) {
      const {
        id: _id,
        version: _v,
        updatedAt: _at,
        state: _state,
        publishedVersion: _pv,
        ...saved
      } = previous;
      Object.assign(skill, saved);
    }
    const key = id ?? crypto.randomUUID();
    const next = version + 1;
    const updatedAt = await appendRevision(key, next, state, skill, c.get('userId'));
    if (!updatedAt) return conflict(c);
    const publishedVersion =
      state === 'published'
        ? next
        : state === 'draft'
          ? (previous?.publishedVersion ?? null)
          : null;
    return c.json({ ...skill, id: key, version: next, state, publishedVersion, updatedAt });
  });
  return app;
}
