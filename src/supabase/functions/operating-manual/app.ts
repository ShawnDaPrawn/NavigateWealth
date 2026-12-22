import type { Context } from 'npm:hono';
import { z } from 'npm:zod@4.6.5';
import { requireAdmin, requireSuperAdmin } from '../server/auth-mw.ts';
import { PermissionsService } from '../server/personnel-permissions-service.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import {
  appendRevision,
  getTaskSkill,
  readLibrary,
  readManual,
  setTaskSkill,
  startTaskWork,
} from '../server/repositories/operating-manual.ts';
import { body, query, validateBody, validateQuery } from '../server/validate.ts';
import { runChange } from '../server/task-run-validation.ts';
import { agentChange, changeAgent, viewAgent } from './agents.ts';
import { changeRun, viewRuns } from './runs.ts';
import { options, validateSharing } from './service.ts';
import { changeTaskSkill, list, startWork, write } from './validation.ts';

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
    // Mirror the To-Do module's capability checks even for direct requests.
    // Publishing and vault lookups additionally require the super admin gate below.
    const capability = c.req.method === 'POST' ? 'edit' : 'view';
    if (
      !manager(c) &&
      !(await PermissionsService.hasCapability(c.get('userId'), 'tasks', capability))
    ) {
      return c.json({ error: 'You do not have this To-Do permission.' }, 403);
    }
    await next();
  });
  // The task picker always uses the staff view, even when the editor has a newer draft.
  app.get(prefix + '/published', validateQuery(list), async (c) => {
    const { q, offset } = query(c, list);
    return c.json(await readManual(false, q, offset));
  });
  const taskPath = prefix + '/tasks/:taskId';
  app.post(taskPath + '/start', validateBody(startWork), async (c) => {
    const id = z.uuid().safeParse(c.req.param('taskId'));
    if (!id.success) return c.json({ error: 'Invalid task' }, 400);
    const { createdAt, updatedAt } = body(c, startWork);
    const task = await startTaskWork(id.data, createdAt, updatedAt, c.get('userId'));
    return task
      ? c.json(task)
      : c.json({ error: 'This task changed or closed. Refresh the board before continuing.' }, 409);
  });
  // The outside agent working on the card. Anyone who may edit tasks can give it one.
  app.get(taskPath + '/agent', viewAgent);
  app.post(taskPath + '/agent', validateBody(agentChange), changeAgent);
  app.get(taskPath + '/runs', (c) => viewRuns(c, manager(c)));
  app.post(taskPath + '/runs', requireSuperAdmin, validateBody(runChange), changeRun);
  const view = async (c: Context, taskId: string) => {
    const current = await getTaskSkill(taskId, manager(c));
    return current ? c.json(current) : c.json({ error: 'Task not found' }, 404);
  };
  app.get(taskPath, async (c) => {
    const id = z.uuid().safeParse(c.req.param('taskId'));
    return id.success ? view(c, id.data) : c.json({ error: 'Invalid task' }, 400);
  });
  app.post(taskPath, validateBody(changeTaskSkill), async (c) => {
    const id = z.uuid().safeParse(c.req.param('taskId'));
    if (!id.success) return c.json({ error: 'Invalid task' }, 400);
    const result = await setTaskSkill(id.data, body(c, changeTaskSkill), c.get('userId'));
    if (result === 'ok') return view(c, id.data);
    if (result === 'missing') return c.json({ error: 'Task not found' }, 404);
    const error =
      result === 'occupied'
        ? 'This task already has a checklist. Link the skill without creating one.'
        : result === 'withdrawn'
          ? 'This version is no longer published. Choose a current skill.'
          : 'The task or its skill changed. Reopen the task before continuing.';
    return c.json({ error }, 409);
  });
  app.get(skills, validateQuery(list), async (c) => {
    const { q, offset } = query(c, list);
    return c.json(await readManual(manager(c), q, offset));
  });
  // Agent Hub → Skills lists every procedure beside the sign-in skills.
  app.get(prefix + '/library', requireSuperAdmin, validateQuery(list), async (c) =>
    c.json(await readLibrary(query(c, list).q)),
  );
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
