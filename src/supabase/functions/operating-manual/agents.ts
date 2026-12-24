/** A To-Do card and the agent working on it: who has it, give it, answer it, take it back. */
import type { Context } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import { VASCO_AGENT_ID } from '../../../shared/task-agents.ts';
import { carriesSecret } from '../server/agent-text.ts';
import {
  answerAgent,
  giveToAgent,
  takeBack,
  taskAgentView,
} from '../server/repositories/task-agents.ts';
import { getTaskDirectory } from '../server/task-directory.ts';
import { body } from '../server/validate.ts';
import { startVasco, vascoLimit, wakeVasco } from '../server/vasco-tasks.ts';

export const agentChange = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('give'),
    createdAt: z.string().min(1).max(80),
    agentId: z.uuid(),
    instructions: z
      .string()
      .trim()
      .min(1, 'Say what the agent should do.')
      .max(4000)
      .refine(
        (text) => !carriesSecret(text),
        'Leave out passwords and codes. The agent asks for a login when it needs one.',
      ),
  }),
  z.strictObject({
    action: z.literal('answer'),
    workId: z.uuid(),
    askedAt: z.iso.datetime({ offset: true }),
    answer: z
      .string()
      .trim()
      .min(1, 'Write an answer.')
      .max(4000)
      .refine((text) => !carriesSecret(text), 'Leave out passwords and codes.'),
  }),
  z.strictObject({ action: z.literal('stop'), workId: z.uuid() }),
]);

const REFUSED = {
  changed: 'The task changed or closed. Reload it before giving it to an agent.',
  agent: 'This agent cannot take tasks at the moment. Choose another.',
  busy: 'An agent already has this task. Take it back first.',
};

export async function viewAgent(c: Context) {
  const id = z.uuid().safeParse(c.req.param('taskId'));
  if (!id.success) return c.json({ error: 'Invalid task' }, 400);
  const view = await taskAgentView(id.data);
  return view ? c.json(view) : c.json({ error: 'Task not found' }, 404);
}

export async function changeAgent(c: Context) {
  const id = z.uuid().safeParse(c.req.param('taskId'));
  if (!id.success) return c.json({ error: 'Invalid task' }, 400);
  const actor = c.get('userId');
  const change = body(c, agentChange);
  if (change.action === 'give') {
    const vasco = change.agentId === VASCO_AGENT_ID;
    const refusal = vasco && (await vascoLimit(c));
    if (refusal) return refusal;
    const result = await giveToAgent(id.data, actor, change);
    if (result !== 'ok') return c.json({ error: REFUSED[result] }, 409);
    if (vasco) await startVasco(id.data, actor);
  } else if (change.action === 'answer') {
    const { people } = await getTaskDirectory(actor);
    const name = people.find((person) => person.id === actor)?.name ?? 'Staff member';
    if (!(await answerAgent(id.data, actor, name, change)))
      return c.json({ error: 'The question was answered or the task changed. Reload it.' }, 409);
    await wakeVasco(c, id.data);
  } else if (!(await takeBack(id.data, change.workId, actor))) {
    return c.json({ error: 'The agent has finished or the task changed. Reload the task.' }, 409);
  }
  return viewAgent(c);
}
