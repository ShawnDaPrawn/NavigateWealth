// @vitest-environment node
/**
 * The MCP task tools. The database decides whose card it is
 * (scripts/ops/check-task-agent-work.sql); here, what an agent is shown, what
 * it may write and that every call carries the connection it came in on.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
const manual = vi.hoisted(() => ({ searchManual: vi.fn(), readManualEntry: vi.fn() }));
vi.mock('../repositories/operating-manual.ts', () => manual);
const cards = vi.hoisted(() => ({
  agentTasks: vi.fn(),
  openCard: vi.fn(),
  addAgentNote: vi.fn(),
  askHelp: vi.fn(),
  tickStep: vi.fn(),
  sendCard: vi.fn(),
  taskAgentView: vi.fn(),
}));
vi.mock('../repositories/task-agents.ts', () => cards);
const rpcCall = vi.hoisted(() => vi.fn());
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: () => ({ rpc: rpcCall }) }));

import type { AgentCard } from '../../../../shared/task-agents.ts';
import mcp from '../password-vault-mcp.ts';
import { connections, events } from '../repositories/vault-store.ts';
import { issueConnection } from '../vault-connections.ts';

const GIVER = 'staff-giver';
const REVIEWER = 'staff-reviewer';
const VIEWER = 'staff-viewer';
const taskId = crypto.randomUUID();
const skillId = crypto.randomUUID();
const card: AgentCard = {
  task: {
    id: taskId,
    title: 'Get the statement',
    description: 'For ID 8001015009087',
    priority: 'medium',
    due: '2026-12-23',
    category: null,
    tags: ['Statements'],
  },
  instructions: 'Download it for the account ending 4471.',
  givenBy: GIVER,
  givenAt: '2026-12-22T09:58:00Z',
  sentBackAt: null,
  question: null,
  answeredAt: null,
  checklist: [
    { id: 'step', text: 'Sign in', done: true, done_by: 'Example Person', done_at: 'x' },
    { id: 'next', text: 'Download', done: false },
  ],
  notes: [{ at: '2026-12-22T09:58:00Z', by: 'Example Person', text: 'Bank account 62812345678' }],
  files: [{ name: 'ID 8001015009087.pdf', type: 'application/pdf', size: 42 }],
  skill: { id: skillId, version: 1 },
};

let agentId: string;
let token: string;

async function rpc(method: string, params?: unknown) {
  const res = await mcp.request('/', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return res.json();
}
async function tool(name: string, args: Record<string, unknown> = {}) {
  const { result, error } = await rpc('tools/call', { name, arguments: args });
  if (error) return { code: error.code };
  const { text } = result.content[0];
  return result.isError ? { refused: text } : JSON.parse(text);
}
const activity = async () => (await events.list()).items.map((event) => event.action);

beforeEach(async () => {
  kvStore.clear();
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  manual.readManualEntry.mockResolvedValue(null);
  cards.openCard.mockResolvedValue(card);
  rpcCall.mockResolvedValue({ data: null, error: null });
  const staff = (id: string, firstName: string, capabilities: string[]) => {
    kvStore.set('personnel:profile:' + id, { id, firstName, lastName: 'Person', status: 'active' });
    kvStore.set('permissions:' + id, {
      personnelId: id,
      modules: { tasks: { access: true, capabilities } },
    });
  };
  staff(GIVER, 'Giver', ['view', 'edit']);
  staff(REVIEWER, 'Reviewer', ['view', 'edit']);
  staff(VIEWER, 'Viewer', ['view']);
  const issued = await issueConnection({
    name: 'Claude',
    tool: 'claude',
    serviceIds: null,
    passwords: 'never',
    redirectUri: '',
    expiresInDays: 1,
  });
  token = issued.token!;
  agentId = issued.connection.id;
  // Used just now, so a call has no "last used" to write.
  const row = (await connections.get(agentId))!;
  await connections.put(agentId, { ...row, lastUsed: new Date().toISOString() });
});

it('offers the task tools to a connected agent and no way to complete a task', async () => {
  const names = (await rpc('tools/list')).result.tools.map((t: { name: string }) => t.name);
  expect(names).toEqual(
    expect.arrayContaining([
      'my_tasks',
      'get_task',
      'tick_step',
      'add_note',
      'read_file',
      'attach_file',
      'ask_for_help',
      'send_for_review',
    ]),
  );
  for (const gone of ['list_assigned_tasks', 'update_task_run', 'complete_task'])
    expect(names).not.toContain(gone);
  expect((await tool('my_tasks', { agent_id: 'another' })).code).toBe(-32602);
});

it('lists only the cards the database gives this connection', async () => {
  const row = { title: 'B', priority: 'low', given_at: 'x', opened: false, asked: false };
  cards.agentTasks.mockResolvedValue([
    { ...row, id: taskId, title: 'ID 8001015009087' },
    { ...row, id: 'back', sent_back_at: 'y' },
    { ...row, id: 'answered', sent_back_at: 'y', answered_at: 'z' },
    { ...row, id: 'asked', opened: true, asked: true },
  ]);
  const { tasks } = await tool('my_tasks');
  expect(cards.agentTasks).toHaveBeenCalledWith(agentId);
  expect(tasks).toEqual([
    { id: taskId, title: 'ID [number removed]', priority: 'low', given_at: 'x', state: 'new' },
    expect.objectContaining({ id: 'back', state: 'sent back, read the newest note' }),
    expect.objectContaining({ id: 'answered', state: 'answered, read the newest note' }),
    expect.objectContaining({ id: 'asked', state: expect.stringContaining('leave it') }),
  ]);
});

it('notes when an agent last checked its tasks, and carries on if it cannot', async () => {
  cards.agentTasks.mockResolvedValue([]);
  await tool('search_logins');
  expect(rpcCall).not.toHaveBeenCalled();
  expect(await tool('my_tasks')).toEqual({ tasks: [] });
  expect(rpcCall.mock.calls).toEqual([['touch_agent', { p_agent: agentId, p_tasks: true }]]);
  rpcCall.mockResolvedValue({ data: null, error: { message: 'unavailable' } });
  expect(await tool('my_tasks')).toEqual({ tasks: [] });
});

it('shows the whole card without identity or bank numbers, and records the read', async () => {
  const read = await tool('get_task', { task_id: taskId });
  expect(cards.openCard).toHaveBeenCalledWith(agentId, taskId);
  expect(read).toMatchObject({
    title: 'Get the statement',
    description: 'For ID [number removed]',
    instructions: 'Download it for the account ending 4471.',
    given_by: 'Giver Person',
    checklist: card.checklist,
    notes: [{ text: 'Bank account [number removed]' }],
    files: [{ name: 'ID [number removed].pdf' }],
  });
  // A password someone typed on the card goes no further.
  cards.openCard.mockResolvedValueOnce({
    ...card,
    notes: [{ at: 'x', by: 'Example Person', text: 'Password:\nhunter2' }],
  });
  const kept = await tool('get_task', { task_id: taskId });
  expect(JSON.stringify(kept)).not.toContain('hunter2');
  expect(kept.notes[0]).toMatchObject({ text: expect.stringContaining('left out') });
  // The linked skill is not shared with this agent, so only that is said.
  expect(read.skill).toContain('not shared with you');
  expect(await activity()).toContain('Read a task');

  manual.readManualEntry.mockResolvedValue({
    id: skillId,
    version: 1,
    title: 'Get a statement',
    category: 'Providers',
    whenToUse: 'A client asks',
    requirements: '',
    steps: ['Open Statements'],
    stopWhen: '',
    completion: 'Filed',
  });
  expect((await tool('get_task', { task_id: taskId })).skill).toContain('Open Statements');
  // Published again since it was linked: neither version is handed over.
  cards.openCard.mockResolvedValue({ ...card, skill: { id: skillId, version: 2 } });
  const changed = (await tool('get_task', { task_id: taskId })).skill;
  expect(changed).toContain('has changed since it was linked');
  expect(changed).not.toContain('Open Statements');
  expect(manual.readManualEntry).toHaveBeenLastCalledWith(skillId, { agentId, serviceIds: null });
});

it('refuses a card that is not, or is no longer, this agent’s', async () => {
  cards.openCard.mockResolvedValue(null);
  cards.taskAgentView.mockResolvedValue({ agents: [], work: { agentId: 'another' } });
  cards.addAgentNote.mockResolvedValue(false);
  cards.askHelp.mockResolvedValue(false);
  cards.tickStep.mockResolvedValue(null);
  for (const [name, args] of [
    ['get_task', {}],
    ['add_note', { note: 'Hello' }],
    ['tick_step', { step_id: 'step' }],
    ['ask_for_help', { question: 'Which one?' }],
    ['send_for_review', { summary: 'Done' }],
  ] as const)
    expect((await tool(name, { task_id: taskId, ...args })).refused, name).toContain('not yours');
  expect(cards.sendCard).not.toHaveBeenCalled();
  expect(await activity()).toEqual([]);
});

it('previews and saves a note, never one with a password', async () => {
  cards.addAgentNote.mockResolvedValue(true);
  const note = { task_id: taskId, note: 'Found the statement' };
  expect(await tool('add_note', { ...note, dry_run: true })).toEqual({
    saved: false,
    note: note.note,
  });
  expect(await activity()).toEqual([]);
  expect(await tool('add_note', note)).toEqual({ saved: true });
  expect(cards.addAgentNote.mock.calls).toEqual([
    [agentId, taskId, note.note, true],
    [agentId, taskId, note.note, false],
  ]);
  expect((await tool('add_note', { ...note, note: 'Password: hunter2' })).refused).toContain(
    'Leave out passwords',
  );
  expect(cards.addAgentNote).toHaveBeenCalledTimes(2);
});

it('ticks a step, and says why it cannot', async () => {
  cards.tickStep.mockResolvedValue({ result: 'ok', done: 2, total: 2 });
  const step = { task_id: taskId, step_id: 'next' };
  expect(await tool('tick_step', { ...step, dry_run: true })).toMatchObject({ saved: false });
  expect(await activity()).toEqual([]);
  expect(await tool('tick_step', step)).toEqual({ saved: true, steps_done: 2, steps: 2 });
  await tool('tick_step', { ...step, done: false });
  expect(cards.tickStep.mock.calls).toEqual([
    [agentId, taskId, 'next', true, true],
    [agentId, taskId, 'next', true, false],
    [agentId, taskId, 'next', false, false],
  ]);
  expect(await activity()).toEqual(expect.arrayContaining(['Ticked a step', 'Unticked a step']));
  for (const [result, reason] of [
    ['no_step', 'no step with that id'],
    ['not_yours', 'you cannot untick it'],
  ]) {
    cards.tickStep.mockResolvedValue({ result });
    expect((await tool('tick_step', step)).refused).toContain(reason);
  }
});

it('asks a person for help, and shows the open question on the card', async () => {
  cards.askHelp.mockResolvedValue(true);
  const ask = { task_id: taskId, question: 'Which account?' };
  expect(await tool('ask_for_help', { ...ask, dry_run: true })).toMatchObject({ asked: false });
  expect(await tool('ask_for_help', ask)).toMatchObject({ asked: true });
  expect(cards.askHelp.mock.calls).toEqual([
    [agentId, taskId, ask.question, true],
    [agentId, taskId, ask.question, false],
  ]);
  expect(await activity()).toEqual(['Asked for help on a task']);
  expect(
    (await tool('ask_for_help', { ...ask, question: 'Is the OTP 123456?' })).refused,
  ).toContain('Leave out passwords');
  cards.openCard.mockResolvedValue({ ...card, question: ask.question });
  expect(await tool('get_task', { task_id: taskId })).toMatchObject({
    waiting_for_an_answer_to: ask.question,
  });
});

it.each([
  ['the saved reviewer', REVIEWER, REVIEWER, 'Reviewer Person'],
  ['whoever gave it, when none is saved', null, GIVER, 'Giver Person'],
  ['whoever gave it, when the saved one may not approve', VIEWER, GIVER, 'Giver Person'],
])('sends the card for review to %s', async (_who, saved, id, name) => {
  kvStore.set('task:' + taskId, { id: taskId, reviewer_id: saved });
  cards.taskAgentView.mockResolvedValue({ agents: [], work: { agentId, givenBy: GIVER } });
  cards.sendCard.mockResolvedValue({ sent: true, unticked: 1 });
  expect(await tool('send_for_review', { task_id: taskId, summary: 'Filed it' })).toEqual({
    sent: true,
    reviewer: name,
    steps_not_ticked: 1,
  });
  expect(cards.sendCard).toHaveBeenCalledWith(agentId, taskId, 'Filed it', id, false);
  expect(await activity()).toContain('Sent a task for review');
});
