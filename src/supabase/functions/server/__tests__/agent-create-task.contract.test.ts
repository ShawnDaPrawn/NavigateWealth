// @vitest-environment node
/**
 * `create_task`: the card it asks for, and what it tells the agent when none is
 * made. When a card is made or not is the database's rule, checked and saved in
 * one step (scripts/ops/check-task-agent-work.sql).
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
const { rpc, listUsers } = vi.hoisted(() => ({ rpc: vi.fn(), listUsers: vi.fn() }));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ rpc, auth: { admin: { listUsers } } }),
}));

import mcp from '../password-vault-mcp.ts';
import { connections, events } from '../repositories/vault-store.ts';
import { issueConnection } from '../vault-connections.ts';
import { CARDS_PER_DAY } from '../vault-task-create.ts';

const mail = { message_id: 'AAMkMessage-1=', conversation_id: 'AAQkConversation-1=' };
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
/** What the database was asked to save. */
const asked = (): { p_task: Record<string, unknown>; [name: string]: unknown }[] =>
  rpc.mock.calls.filter(([name]) => name === 'create_agent_card').map(([, args]) => args);
const answers = (data: Record<string, unknown>) =>
  rpc.mockImplementation(async (name: string) => ({
    data: name === 'create_agent_card' ? data : null,
    error: null,
  }));
const made = async () =>
  (await events.list()).items.filter(({ action }) => action === 'Made a task');

beforeEach(async () => {
  kvStore.clear();
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  answers({ made: true });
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

it('asks for one card from an email, with no owner, and says which agent made it', async () => {
  const told = await create({
    title: ' Send the tax certificate ',
    description: 'A client asked by email on 24 December.',
    due: '2026-12-31',
    priority: 'high',
    steps: ['Find it', 'Send it'],
    email: mail,
  });
  const [{ p_task: task, ...rest }] = asked();
  expect(told).toMatchObject({ created: true, link: expect.stringContaining('task=' + task.id) });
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
  });
  expect(rest).toEqual({
    p_agent: agentId,
    p_steps: [
      { id: expect.any(String), text: 'Find it', completed: false },
      { id: expect.any(String), text: 'Send it', completed: false },
    ],
    p_separate: false,
    p_limit: CARDS_PER_DAY,
    p_dry_run: false,
  });
  expect(await made()).toEqual([expect.objectContaining({ detail: 'task ' + task.id })]);
});

it('gives the card of one email one ID, whatever it is called and however it is asked', async () => {
  await create({ title: 'Send the certificate', email: mail });
  await create({ title: 'Another title', email: mail, separate: true });
  await create({ title: 'Send the certificate', email: { message_id: 'AAMkOther-1' } });
  const [one, two, other] = asked().map(({ p_task }) => p_task.id);
  expect(two).toBe(one);
  expect(other).not.toBe(one);
  expect(one).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

it('gives a card someone asked for one ID a day', async () => {
  await create({ title: 'Call the provider' });
  await create({ title: 'call  the Provider' });
  await create({ title: 'Call the client' });
  const [one, two, other] = asked().map(({ p_task }) => p_task.id);
  expect(two).toBe(one);
  expect(other).not.toBe(one);
  expect(asked()[0].p_task.source).toEqual({ kind: 'agent', agent: 'Claude' });
});

it('shows the card that is there already, without its numbers', async () => {
  const cards = [{ title: 'ID 8001015009087', status: 'awaiting_approval', created: 'x' }];
  answers({ made: false, why: 'same', cards });
  const told = await create({ title: 'Reply', email: mail });
  expect(told).toEqual({
    created: false,
    already: [{ title: 'ID [number removed]', status: 'in review', created: 'x' }],
    next: expect.stringContaining('This email already has a card'),
  });
  expect((await create({ title: 'Reply' })).next).toContain('already made this card today');
  expect(await made()).toEqual([]);
});

it('makes a second card for a conversation only when it is told to', async () => {
  answers({
    made: false,
    why: 'conversation',
    cards: [{ title: 'Reply', status: 'new', created: 'x' }],
  });
  const told = await create({ title: 'Send the form', email: mail });
  expect(told).toMatchObject({ created: false, already: [{ title: 'Reply', status: 'to do' }] });
  expect(told.next).toContain('separate');
  await create({ title: 'Send the form', email: mail, separate: true });
  expect(asked().map(({ p_separate }) => p_separate)).toEqual([false, true]);
});

it('says when it was only a check, and when the day is full', async () => {
  answers({ made: false, why: 'checked', cards: [] });
  expect(await create({ title: 'Reply', email: mail, dry_run: true })).toEqual({
    created: false,
    checked: true,
  });
  expect(asked()[0].p_dry_run).toBe(true);
  answers({ made: false, why: 'limit', cards: [] });
  expect((await create({ title: 'Reply', email: mail })).refused).toContain(
    `${CARDS_PER_DAY} cards in the last 24 hours`,
  );
  expect(await made()).toEqual([]);
});

it('refuses a password and a wrong value before anything is looked up', async () => {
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
  expect(asked()).toEqual([]);
});

/** A client who signs in with `email`, looked after by `adviser`. */
function client(id: string, email: string, profile: Record<string, unknown> = {}) {
  kvStore.set(`user_profile:${id}:personal_info`, { accountStatus: 'active', ...profile });
  return { id, email, user_metadata: {} };
}
function staff(id: string, access: boolean) {
  kvStore.set('personnel:profile:' + id, {
    id,
    firstName: 'Sam',
    lastName: 'Ndlovu',
    email: id + '@example.test',
    status: 'active',
    role: 'adviser',
  });
  kvStore.set('permissions:' + id, { personnelId: id, modules: { tasks: { access } } });
}
const from = (address: string) => create({ title: 'Reply', email: { ...mail, from: address } });
const links = () =>
  rpc.mock.calls.filter(([name]) => name === 'set_task_client').map(([, args]) => args.p_client);

it('links the client who sent the email and gives the card to their adviser', async () => {
  staff('adviser-1', true);
  const lee = client('client-1', 'lee@example.test', { adviserId: 'adviser-1' });
  listUsers.mockResolvedValue({ data: { users: [lee, client('client-2', 'x@example.test')] } });
  const told = await from('Lee@Example.test');
  const [{ p_task: task }] = asked();
  expect(task).toMatchObject({ assignee_id: 'adviser-1', assignee_initials: 'SN' });
  expect(links()).toEqual(['client-1']);
  // The agent could otherwise ask who is on the book.
  expect(JSON.stringify(told)).not.toMatch(/client-1|adviser|Sam/);
});

it('leaves the card without an owner when nobody can take it', async () => {
  staff('adviser-1', false);
  const lee = client('client-1', 'lee@example.test', { adviserId: 'adviser-1' });
  listUsers.mockResolvedValue({ data: { users: [lee, client('client-2', 'x@example.test')] } });
  await from('lee@example.test');
  await from('x@example.test');
  expect(asked().map(({ p_task }) => p_task.assignee_id)).toEqual([null, null]);
  expect(links()).toEqual(['client-1', 'client-2']);
});

it('links nobody when the address is unknown, shared or cannot be looked up', async () => {
  const both = { secondaryEmail: 'home@example.test' };
  listUsers.mockResolvedValue({
    data: {
      users: [
        client('client-1', 'lee@example.test', both),
        client('client-2', 'x@example.test', both),
        client('client-3', 'gone@example.test', { accountStatus: 'closed' }),
      ],
    },
  });
  for (const address of [
    'stranger@example.test',
    'home@example.test',
    'gone@example.test',
    '/O=EXCHANGE/CN=RECIPIENTS/CN=LEE',
    ' ',
  ])
    expect(await from(address)).toMatchObject({ created: true });
  listUsers.mockRejectedValue(new Error('down'));
  expect(await from('lee@example.test')).toMatchObject({ created: true });
  expect(links()).toEqual([]);
});

it('takes a shared mailbox to be the person who signs in with it', async () => {
  listUsers.mockResolvedValue({
    data: {
      users: [
        client('parent', 'home@example.test'),
        client('child', 'home+child@example.test', { secondaryEmail: 'home@example.test' }),
      ],
    },
  });
  await from('home@example.test');
  expect(links()).toEqual(['parent']);
});

it.each([
  ['the profile', { email: 'Work@Example.test' }],
  ['an older profile', { personalInformation: { email: 'work@example.test' } }],
  ['the second address', { secondaryEmail: 'work@example.test' }],
])('links a client by an address saved in %s, not only the sign-in', async (_where, saved) => {
  listUsers.mockResolvedValue({
    data: { users: [client('client-1', 'lee@example.test', saved)] },
  });
  await from('work@example.test');
  expect(links()).toEqual(['client-1']);
});

it('links someone whose application is not approved yet', async () => {
  staff('adviser-1', true);
  const applicant = { accountStatus: 'submitted_for_review', applicationStatus: 'submitted' };
  listUsers.mockResolvedValue({
    data: {
      users: [
        client('client-1', 'lee@example.test', { ...applicant, adviserId: 'adviser-1' }),
        client('client-2', 'no@example.test', { ...applicant, accountStatus: 'declined' }),
      ],
    },
  });
  await from('lee@example.test');
  await from('no@example.test');
  expect(links()).toEqual(['client-1']);
  expect(asked().map(({ p_task }) => p_task.assignee_id)).toEqual(['adviser-1', null]);
});

it('takes an email from the firm itself to be from a colleague, never a client', async () => {
  listUsers.mockResolvedValue({
    data: {
      users: [
        client('client-1', 'lee@example.test', { secondaryEmail: 'sam@navigatewealth.co' }),
        client('client-2', 'pat@navigatewealth.co'),
      ],
    },
  });
  await from('Sam@NavigateWealth.co');
  await from('pat@navigatewealth.co');
  expect(links()).toEqual([]);
});

it('looks nobody up for a check or a card that is there already', async () => {
  answers({ made: false, why: 'checked', cards: [] });
  await create({ title: 'Reply', email: { ...mail, from: 'lee@example.test' }, dry_run: true });
  expect(listUsers).not.toHaveBeenCalled();
  answers({ made: false, why: 'same', cards: [] });
  await from('lee@example.test');
  expect(links()).toEqual([]);
});
