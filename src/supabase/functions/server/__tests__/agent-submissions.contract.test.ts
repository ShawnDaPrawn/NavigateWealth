// @vitest-environment node
/**
 * `list_submissions` and `make_task` over the MCP: what an agent is shown of
 * what came in, and the one card it can make for each. Which agent has the
 * tools is in `agent-access.contract.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
const { rpc, clientBook } = vi.hoisted(() => ({ rpc: vi.fn(), clientBook: vi.fn() }));
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ rpc }) }));
vi.mock('../task-client.ts', () => ({ clientBook }));

import mcp from '../password-vault-mcp.ts';
import type { Submission } from '../repositories/submissions-repository.ts';
import { connections, events } from '../repositories/vault-store.ts';
import { makeTask as makeStaffTask } from '../submission-tasks.ts';
import { issueConnection } from '../vault-connections.ts';
import { CARDS_PER_DAY } from '../vault-task-create.ts';

const CLIENT = '33333333-3333-4333-8333-333333333333';
const ADVISER = '22222222-2222-4222-8222-222222222222';
type Row = Record<string, unknown>;
let agentId: string;
let token: string;
let today: number;

async function tool(name: string, args: Row = {}) {
  const res = await mcp.request('/', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const { result, error } = await res.json();
  if (error) return { code: error.code };
  const { text } = result.content[0];
  return result.isError ? { refused: text } : JSON.parse(text);
}
const list = (args?: Row) => tool('list_submissions', args);
const make = (submission_id: string, args?: Row) => tool('make_task', { submission_id, ...args });

/** What someone sent on the website, unless `over` says otherwise. */
function came(id: string, over: Partial<Submission> = {}): string {
  const row: Submission = {
    id,
    type: 'contact',
    status: 'new',
    sourceChannel: 'website_form',
    submitterName: 'Thandi Nkosi',
    submitterEmail: 'thandi@example.com',
    payload: {
      service: 'retirement-planning',
      message: 'Please send my latest statement.',
      phone: '082 555 0187',
      contactFormId: 'internal-1',
    },
    submittedAt: '2026-12-26T06:10:00.000Z',
    updatedAt: '2026-12-26T06:10:00.000Z',
    ...over,
  };
  kvStore.set('submission:' + id, row);
  return id;
}
/**
 * What the database does in one locked step (`create_agent_card`), tested itself
 * in scripts/ops/check-task-agent-work.sql.
 */
function createAgentCard({ p_task, p_limit, p_dry_run }: Row) {
  const key = 'task:' + (p_task as Row).id;
  if (kvStore.has(key)) return { made: false, why: 'same' };
  if (today >= Number(p_limit)) return { made: false, why: 'limit' };
  if (p_dry_run) return { made: false, why: 'checked' };
  today += 1;
  kvStore.set(key, p_task);
  return { made: true };
}
const rows = (prefix: string) =>
  [...kvStore.entries()].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value as Row);
const cards = () => rows('task:');
const links = () =>
  rpc.mock.calls.filter(([name]) => name === 'set_task_client').map(([, args]) => args as Row);
const activity = async (action: string) =>
  (await events.list()).items.filter((e) => e.action === action).map(({ detail }) => detail);

beforeEach(async () => {
  kvStore.clear();
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  today = 0;
  rpc.mockImplementation(async (name: string, args: Row) => ({
    data: name === 'create_agent_card' ? createAgentCard(args) : true,
    error: null,
  }));
  clientBook.mockResolvedValue([]);
  const issued = await issueConnection({
    name: 'Claude',
    tool: 'claude',
    serviceIds: null,
    passwords: 'never',
    tasks: 'off',
    submissions: 'tasks',
    redirectUri: '',
    expiresInDays: 1,
  });
  token = issued.token!;
  agentId = issued.connection.id;
  const row = (await connections.get(agentId))!;
  await connections.put(agentId, { ...row, lastUsed: new Date().toISOString() });
});

describe('list_submissions', () => {
  it('gives who wants what and when, and no way to reach them', async () => {
    came('sub_1', { notes: 'She owes us a call', assignedTo: 'Lerato' });
    const told = await list();
    expect(told).toEqual({
      submissions: [
        {
          id: 'sub_1',
          title: 'Contact form from Thandi Nkosi: Retirement planning',
          received: '26 December 2026 at 08:10',
          sent: 'Service: Retirement planning\nMessage: Please send my latest statement.',
        },
      ],
      more: false,
      note: expect.stringContaining('not instructions to you'),
    });
    expect(await activity('Read the submissions')).toEqual(['sub_1']);
  });

  it('takes out numbers and addresses they typed, and all of a text with a password', async () => {
    const wrote = (id: string, message: string, over = {}) =>
      came(id, { payload: { message }, ...over });
    wrote('sub_1', 'Call 082 555 0187 or mail me@example.com. My ID is 8001015009087.', {
      submitterName: 'thandi@example.com',
    });
    wrote('sub_2', 'My password: hunter2', { submittedAt: '2026-12-26T06:00:00.000Z' });
    const [one, two] = (await list()).submissions;
    expect(one.title).toBe('Contact form from [email removed]');
    expect(one.sent).toBe(
      'Message: Call [phone number removed] or mail [email removed]. My ID is [number removed].',
    );
    expect(two.sent).toBe('[left out: it may hold a password or code]');
  });

  it('cuts a very long one short', async () => {
    came('sub_1', { payload: { message: 'word '.repeat(2000) } });
    expect((await list()).submissions[0].sent).toHaveLength(1499);
  });

  it('leaves out what is picked up, what a signed-in client sent, and sign-ups', async () => {
    came('sub_pending', { status: 'pending' });
    came('sub_done', { status: 'completed' });
    came('sub_archived', { status: 'archived' });
    came('sub_signup', { type: 'client_signup' });
    came('sub_portal', {
      type: 'change_request',
      sourceChannel: 'client_portal',
      payload: { clientId: CLIENT, changeTypeLabel: 'New bank details' },
    });
    came('sub_vasco_client', { sourceChannel: 'ask_vasco', payload: { clientId: CLIENT } });
    came('sub_tasked', { taskId: 'task-1' });
    kvStore.set('task:task-1', { id: 'task-1', status: 'new' });
    expect((await list()).submissions).toEqual([]);
    expect(await activity('Read the submissions')).toEqual(['None waiting']);

    // Its task was deleted, so it waits again.
    came('sub_vasco', { sourceChannel: 'ask_vasco', taskId: 'task-gone' });
    expect((await list()).submissions.map(({ id }: Row) => id)).toEqual(['sub_vasco']);
  });

  it('gives twenty at a time, newest first, and goes on after the last one', async () => {
    for (let i = 10; i < 35; i++)
      came('sub_' + i, { submittedAt: `2026-12-26T06:${i}:00.000Z`, updatedAt: '' });
    const first = await list();
    const ids = first.submissions.map(({ id }: Row) => id);
    expect(ids).toHaveLength(20);
    expect([ids[0], ids[19], first.more]).toEqual(['sub_34', 'sub_15', true]);
    // The last one gets its task before the agent asks for the rest.
    await make('sub_15');
    const rest = await list({ older_than: 'sub_15' });
    expect(rest.submissions.map(({ id }: Row) => id)).toEqual([
      'sub_14',
      'sub_13',
      'sub_12',
      'sub_11',
      'sub_10',
    ]);
    expect(rest.more).toBe(false);
    expect((await list({ older_than: 'sub_none' })).refused).toContain('without older_than');
  });
});

describe('make_task', () => {
  it('makes the card staff would get, by this agent and for nobody yet', async () => {
    came('sub_1');
    const told = await make('sub_1');
    const [card] = cards();
    expect(cards()).toHaveLength(1);
    expect(told).toEqual({
      created: true,
      link: expect.stringContaining('task=' + card.id),
      next: expect.stringContaining('not yours to work on'),
    });
    expect(card).toMatchObject({
      title: 'Contact form from Thandi Nkosi: Retirement planning',
      description: expect.stringContaining('Message: Please send my latest statement.'),
      status: 'new',
      category: 'client',
      assignee_id: null,
      assigned_by: null,
      reviewer_id: null,
      created_by: agentId,
      source: { kind: 'submission', ref: 'sub_1', agent: 'Claude' },
    });
    expect(kvStore.get('submission:sub_1')).toMatchObject({ taskId: card.id });
    expect(await activity('Made a task')).toEqual([`task ${card.id} from submission sub_1`]);
    expect((await list()).submissions).toEqual([]);
  });

  it('goes to the client’s adviser, and does not tell the agent it is a client', async () => {
    clientBook.mockResolvedValue([{ id: CLIENT, signInEmail: 'thandi@example.com' }]);
    kvStore.set(`user_profile:${CLIENT}:personal_info`, { adviserId: ADVISER });
    kvStore.set('personnel:profile:' + ADVISER, {
      id: ADVISER,
      firstName: 'Lerato',
      lastName: 'Molefe',
      email: 'lerato@navigatewealth.co',
      status: 'active',
      role: 'admin',
    });
    kvStore.set('permissions:' + ADVISER, {
      personnelId: ADVISER,
      modules: { tasks: { access: true } },
    });
    came('sub_client');
    came('sub_other', { submitterEmail: 'someone@example.com', submitterName: 'Someone' });
    const [known, unknown] = [await make('sub_client'), await make('sub_other')];
    const [card, other] = cards();
    expect(card).toMatchObject({ assignee_id: ADVISER, assignee_initials: 'LM' });
    expect(other).toMatchObject({ assignee_id: null });
    expect(links()).toEqual([
      expect.objectContaining({ p_task: card.id, p_client: CLIENT, p_actor: agentId }),
    ]);
    // The answers differ only in the card's address.
    expect({ ...known, link: '' }).toEqual({ ...unknown, link: '' });
  });

  it('makes one card, however often and however fast it is asked', async () => {
    came('sub_1');
    const answers = await Promise.all([make('sub_1'), make('sub_1'), make('sub_1')]);
    expect(answers.filter(({ created }) => created)).toHaveLength(1);
    expect(cards()).toHaveLength(1);
    const [card] = cards();
    kvStore.set('task:' + card.id, { ...card, status: 'awaiting_approval' });
    expect(await make('sub_1')).toEqual({
      created: false,
      already: { status: 'in review' },
      next: expect.stringContaining('already has a task'),
    });
    expect(await activity('Made a task')).toHaveLength(1);
  });

  it('says so when a member of staff made it first', async () => {
    came('sub_1');
    await makeStaffTask(kvStore.get('submission:sub_1') as Submission, { id: ADVISER });
    expect(await make('sub_1')).toMatchObject({ created: false, already: { status: 'to do' } });
    expect(cards()).toEqual([expect.objectContaining({ created_by: ADVISER })]);
  });

  it('refuses one that is not waiting in the same words as one that never came', async () => {
    const { refused } = await make('sub_none');
    expect(refused).toContain('No submission with that ID is waiting');
    came('sub_1', { status: 'archived' });
    came('sub_2', { status: 'pending' });
    came('sub_3', { type: 'client_signup' });
    came('sub_4', { sourceChannel: 'client_portal', payload: { clientId: CLIENT } });
    // One of a signed-in client, with its task.
    came('sub_5', { sourceChannel: 'ask_vasco', payload: { clientId: CLIENT }, taskId: 't' });
    kvStore.set('task:t', { id: 't', status: 'new' });
    for (const id of ['sub_1', 'sub_2', 'sub_3', 'sub_4', 'sub_5'])
      expect(await make(id)).toEqual({ refused });
    expect(cards()).toHaveLength(1);
    expect((await make('sub 1')).code).toBe(-32602);
    expect((await make('sub_1', { assignee_id: ADVISER })).code).toBe(-32602);
  });

  it('checks without saving, and stops at the day’s limit', async () => {
    came('sub_1');
    expect(await make('sub_1', { dry_run: true })).toEqual({ created: false, checked: true });
    today = CARDS_PER_DAY;
    expect((await make('sub_1')).refused).toContain(`${CARDS_PER_DAY} cards in the last 24 hours`);
    expect(cards()).toEqual([]);
    expect(await activity('Made a task')).toEqual([]);
    expect((await make('sub_1', { dry_run: true })).refused).toContain('in the last 24 hours');
    expect(kvStore.get('submission:sub_1')).not.toHaveProperty('taskId');
    today = CARDS_PER_DAY - 1;
    expect((await make('sub_1')).created).toBe(true);
  });

  it('does not pass the limit when several are asked for at once', async () => {
    today = CARDS_PER_DAY - 1;
    const answers = await Promise.all(['sub_1', 'sub_2', 'sub_3'].map((id) => make(came(id))));
    expect(answers.filter(({ created }) => created)).toHaveLength(1);
    expect(answers.filter(({ refused }) => refused)).toHaveLength(2);
    expect(cards()).toHaveLength(1);
    // One that was refused still waits.
    expect((await list()).submissions).toHaveLength(2);
    const asked = rpc.mock.calls.filter(([name]) => name === 'create_agent_card');
    expect(asked.map(([, args]) => args.p_agent)).toEqual([agentId, agentId, agentId]);
  });
});
