// @vitest-environment node
/**
 * `create_task`: the card it makes, and when it makes none. Which cards came
 * from an email is the database's answer (scripts/ops/check-task-agent-work.sql).
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
const db = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn() }));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({ rpc: db.rpc, from: () => ({ insert: db.insert }) }),
}));

import mcp from '../password-vault-mcp.ts';
import { connections, events } from '../repositories/vault-store.ts';
import { issueConnection } from '../vault-connections.ts';
import { CARDS_PER_DAY } from '../vault-task-create.ts';

const mail = { message_id: 'AAMkMessage-1=', conversation_id: 'AAQkConversation-1=' };
const free = { today: 0, top: -4, cards: [] as unknown[] };
let agentId: string;
let token: string;

async function create(args: Record<string, unknown>) {
  const res = await mcp.request('/', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'create_task', arguments: args },
    }),
  });
  const { result, error } = await res.json();
  if (error) return { code: error.code };
  const { text } = result.content[0];
  return result.isError ? { refused: text } : JSON.parse(text);
}
const saved = () =>
  [...kvStore.entries()]
    .filter(([key]) => key.startsWith('task:'))
    .map(([, value]) => value as Record<string, unknown>);
const found = (answer: Partial<typeof free>) =>
  db.rpc.mockImplementation(async (name: string) => ({
    data: name === 'check_new_card' ? { ...free, ...answer } : null,
    error: null,
  }));

beforeEach(async () => {
  kvStore.clear();
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  found({});
  const issued = await issueConnection({
    name: 'Claude',
    tool: 'claude',
    serviceIds: null,
    passwords: 'never',
    tasks: 'off',
    makesTasks: true,
    redirectUri: '',
    expiresInDays: 1,
  });
  token = issued.token!;
  agentId = issued.connection.id;
  const row = (await connections.get(agentId))!;
  await connections.put(agentId, { ...row, lastUsed: new Date().toISOString() });
});

it('puts a card from an email first in To do, with no owner, and says which agent made it', async () => {
  const made = await create({
    title: ' Send the tax certificate ',
    description: 'A client asked by email on 24 December.',
    due: '2026-12-31',
    priority: 'high',
    email: mail,
  });
  const [task] = saved();
  expect(made).toMatchObject({ created: true, link: expect.stringContaining('task=' + task.id) });
  expect(db.rpc).toHaveBeenCalledWith('check_new_card', {
    p_agent: agentId,
    p_message: mail.message_id,
    p_thread: mail.conversation_id,
  });
  expect(task).toMatchObject({
    title: 'Send the tax certificate',
    status: 'new',
    priority: 'high',
    due_date: '2026-12-31',
    assignee_id: null,
    reviewer_id: null,
    created_by: agentId,
    source: {
      kind: 'email',
      ref: mail.message_id,
      thread: mail.conversation_id,
      agent: 'Claude',
    },
    sort_order: -5,
  });
  const [event] = (await events.list()).items;
  expect(event).toMatchObject({ action: 'Made a task', detail: 'task ' + task.id });
});

it('makes one card for an email, whatever it is called and whoever asks again', async () => {
  // The database cannot see the first card yet, as when two runs overlap.
  await create({ title: 'Send the certificate', email: mail });
  const again = await create({ title: 'Another title', email: mail, separate: true });
  expect(again).toMatchObject({
    created: false,
    already: [{ title: 'Send the certificate', status: 'to do' }],
  });
  expect(saved()).toHaveLength(1);
  // Written by the other run between this one's look and its save.
  db.insert.mockResolvedValue({ error: { code: '23505' } });
  expect(
    await create({ title: 'Third', email: { message_id: 'AAMkOther-1' }, steps: ['Look'] }),
  ).toMatchObject({ created: false });
  expect(saved()).toHaveLength(1);
});

it('finds the card the older routine made for the same email', async () => {
  found({
    cards: [
      { title: 'ID 8001015009087', status: 'completed', created: 'x', same: true },
      { title: 'Another', status: 'new', created: 'y', same: false },
    ],
  });
  expect(await create({ title: 'Reply', email: mail, separate: true })).toMatchObject({
    created: false,
    already: [{ title: 'ID [number removed]', status: 'completed', created: 'x' }],
  });
  expect(saved()).toHaveLength(0);
});

it('makes a second card for a conversation only when it is told to', async () => {
  found({ cards: [{ title: 'Reply', status: 'awaiting_approval', created: 'x', same: false }] });
  const told = await create({ title: 'Send the form', email: mail });
  expect(told).toMatchObject({
    created: false,
    already: [{ title: 'Reply', status: 'in review' }],
  });
  expect(told.next).toContain('separate');
  expect(saved()).toHaveLength(0);
  expect(await create({ title: 'Send the form', email: mail, separate: true })).toMatchObject({
    created: true,
  });
  expect(saved()).toHaveLength(1);
});

it('makes a card someone asked for, once a day', async () => {
  expect(await create({ title: 'Call the provider' })).toMatchObject({ created: true });
  expect(await create({ title: 'call  the Provider' })).toMatchObject({
    created: false,
    already: [{ title: 'Call the provider' }],
  });
  expect(saved()).toEqual([
    expect.objectContaining({ source: { kind: 'agent', agent: 'Claude' } }),
  ]);
});

it('saves the steps with the card', async () => {
  db.insert.mockResolvedValue({ error: null });
  expect(
    await create({ title: 'Two things', steps: ['Send the form', 'Call back'], email: mail }),
  ).toMatchObject({ created: true });
  const [rows] = db.insert.mock.calls[0];
  expect(rows[0].key).toBe('task:' + rows[0].value.id);
  expect(rows[1]).toMatchObject({
    key: 'task_checklist:' + rows[0].value.id,
    value: [
      { text: 'Send the form', completed: false },
      { text: 'Call back', completed: false },
    ],
  });
});

it('saves nothing on a dry run, over the limit, with a password or with a wrong value', async () => {
  expect(await create({ title: 'Reply', email: mail, dry_run: true })).toEqual({
    created: false,
    checked: true,
  });
  for (const secret of [
    { title: 'Reply', description: 'Password: hunter2' },
    { title: 'Reply', steps: ['Sign in', 'Password: hunter2'] },
  ])
    expect((await create(secret)).refused).toContain('Leave out passwords');
  for (const wrong of [
    { title: ' ' },
    { title: 'Reply', due: 'Friday' },
    { title: 'Reply', priority: 'critical' },
    { title: 'Reply', assignee_id: 'someone' },
    { title: 'Reply', email: { message_id: 'short' } },
  ])
    expect((await create(wrong)).code).toBe(-32602);
  found({ today: CARDS_PER_DAY });
  expect((await create({ title: 'Reply', email: mail })).refused).toContain('the most allowed');
  expect(saved()).toHaveLength(0);
  expect(db.insert).not.toHaveBeenCalled();
});
