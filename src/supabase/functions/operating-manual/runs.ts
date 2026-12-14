import type { Context } from 'npm:hono';
import { z } from 'npm:zod@4.6.5';
import { chargeAiUsage } from '../server/ai-usage-limit.ts';
import {
  internalWork,
  reportInternal,
  reviewRun,
  startRun,
  taskRuns,
} from '../server/repositories/task-runs.ts';
import { runChange } from '../server/task-run-validation.ts';
import { body } from '../server/validate.ts';
import { createDraft } from './draft.ts';

// Claim once, then read the current scoped projection immediately before model use.
// Cancellation, task edits, relinking or a changed grant also prevent saving late results.
async function work(runId: string, actor: string) {
  const revision = await reportInternal({
    runId,
    revision: 1,
    action: 'claim',
    note: 'Checking the procedure and preparing a draft.',
  });
  if (!revision) return;
  try {
    const [job] = await internalWork(runId);
    if (!job || job.revision !== revision) return;
    const result = await createDraft(job, actor);
    await reportInternal({ runId, revision, ...result });
  } catch {
    await reportInternal({
      runId,
      revision,
      action: 'block',
      note: 'Vasco could not finish a safe draft. Check the brief and procedure before trying again.',
    });
  }
}

export async function viewRuns(c: Context, manage: boolean) {
  const id = z.uuid().safeParse(c.req.param('taskId'));
  if (!id.success) return c.json({ error: 'Invalid task' }, 400);
  return c.json(await taskRuns(id.data, manage));
}

export async function changeRun(c: Context) {
  const id = z.uuid().safeParse(c.req.param('taskId'));
  if (!id.success) return c.json({ error: 'Invalid task' }, 400);
  const actor = c.get('userId');
  const change = body(c, runChange);
  const conflict = () =>
    c.json(
      { error: 'The task, assignment or permissions changed. Reload the task before continuing.' },
      409,
    );
  if (change.action === 'start') {
    if (change.agentId === null) {
      const denied = await chargeAiUsage(c, { surface: 'ai-intelligence', userId: actor });
      if (denied) return denied;
    }
    const runId = await startRun(id.data, actor, change);
    if (!runId) return conflict();
    if (change.agentId === null) {
      const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (work: Promise<void>) => void } })
        .EdgeRuntime;
      const pending = work(runId, actor).catch(() =>
        console.error('Task worker could not record progress'),
      );
      if (runtime?.waitUntil) runtime.waitUntil(pending);
      else await pending;
    }
  } else if (!(await reviewRun(id.data, actor, change))) return conflict();
  return viewRuns(c, true);
}
