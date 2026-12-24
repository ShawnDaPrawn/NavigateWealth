// @vitest-environment node
/**
 * `get_task_client` over the MCP: off until a super admin switches it on, only
 * the client of a card the agent holds (the database decides whose card it is,
 * scripts/ops/check-task-agent-work.sql), never more than the person who gave
 * the card may open, and only the parts asked for.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
vi.mock('../repositories/operating-manual.ts', () => ({}));
const cards = vi.hoisted(() => ({ cardClient: vi.fn(), openCard: vi.fn() }));
vi.mock('../repositories/task-agents.ts', () => cards);
const getUserById = vi.hoisted(() => vi.fn());
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ auth: { admin: { getUserById } } }),
}));

import type { VaultConnection } from '../../../../shared/password-manager.ts';
import mcp from '../password-vault-mcp.ts';
import { connections, events } from '../repositories/vault-store.ts';
import { issueConnection } from '../vault-connections.ts';

const GIVER = 'aaaabbbb-cccc-4ddd-aeee-ffffffff0001';
const CLIENT = 'aaaabbbb-cccc-4ddd-aeee-ffffffff0011';
const PROFILE = `user_profile:${CLIENT}:personal_info`;
const taskId = crypto.randomUUID();
let agentId: string;
let token: string;
let giverRole: string;

async function rpc(method: string, params?: unknown) {
  const res = await mcp.request('/', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return res.json();
}
async function tool(name: string, args: Record<string, unknown>) {
  const { result, error } = await rpc('tools/call', { name, arguments: args });
  if (error) return { code: error.code };
  const { text } = result.content[0];
  return result.isError ? { refused: text } : JSON.parse(text);
}
const read = (...parts: string[]) => tool('get_task_client', { task_id: taskId, parts });
const set = async (access: Partial<VaultConnection>) =>
  connections.put(agentId, { ...(await connections.get(agentId))!, ...access });
const profile = (change: Record<string, unknown>) =>
  kvStore.set(PROFILE, { ...(kvStore.get(PROFILE) as object), ...change });
const activity = async () => (await events.list()).items.map((e) => [e.action, e.detail]);

beforeEach(async () => {
  kvStore.clear();
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  giverRole = 'admin';
  getUserById.mockImplementation(async (id: string) => ({
    data: {
      user:
        id === GIVER
          ? { id, email: 'giver@example.test', app_metadata: { role: giverRole } }
          : { id, email: 'lee@example.test', user_metadata: {}, created_at: '2025-01-01' },
    },
    error: null,
  }));
  kvStore.set('permissions:' + GIVER, {
    personnelId: GIVER,
    modules: { tasks: { access: true }, clients: { access: true, capabilities: ['view'] } },
  });
  kvStore.set(PROFILE, {
    clientNumber: 'NAV-ZA-0042',
    accountStatus: 'active',
    adviserId: 'someone-else',
    idNumber: '8001015009087',
    dateOfBirth: '1980-01-01',
    chronicConditions: ['Asthma'],
    grossMonthlyIncome: 45_000,
    familyMembers: [{ name: 'Private Person' }],
    residentialAddressLine1: '1 Example Street',
    residentialCity: 'Cape Town',
    personalInformation: {
      title: 'Dr',
      firstName: 'Lee',
      lastName: 'Day',
      cellphone: '082 123 4567',
      taxNumber: '0123456789',
    },
  });
  kvStore.set('config:schema:retirement_pre', {
    fields: [
      { id: 'p_1', name: 'Policy Number' },
      { id: 'p_2', name: 'Current Value' },
      { id: 'p_3', name: 'Notes' },
    ],
  });
  kvStore.set(`policies:client:${CLIENT}`, [
    {
      id: 'p',
      categoryId: 'retirement_pre',
      providerName: 'Example Life',
      data: {
        p_1: '9012345678',
        p_2: 1250000,
        p_3: 'Pays to bank account 62812345678',
        account_number: 62812345678,
      },
    },
  ]);
  const file = { userId: CLIENT, type: 'document', productCategory: 'Retirement' };
  kvStore.set(`document:${CLIENT}:1`, {
    ...file,
    title: 'Statement for ID 8001015009087',
    uploadDate: '2026-12-01',
    policyNumber: '9012345678',
    filePath: 'private/path.pdf',
  });
  kvStore.set(`document:${CLIENT}:2`, { ...file, title: 'Hidden', isHidden: true });
  cards.cardClient.mockResolvedValue({ clientId: CLIENT, givenBy: GIVER });
  cards.openCard.mockResolvedValue({
    task: { id: taskId, title: 'Get the statement', description: null, tags: [] },
    instructions: 'Do it',
    givenBy: GIVER,
    checklist: [],
    notes: [],
    files: [],
    skill: null,
  });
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
  await set({ clients: 'task', lastUsed: new Date().toISOString() });
});

it('is off until a super admin switches it on, and needs the agent’s tasks too', async () => {
  const offered = async () =>
    (await rpc('tools/list')).result.tools.some(
      (t: { name: string }) => t.name === 'get_task_client',
    );
  expect(await offered()).toBe(true);
  expect((await tool('get_task', { task_id: taskId })).client).toContain('get_task_client');
  // The first is how a connection made before the switch is stored.
  for (const off of [{ clients: undefined }, { clients: 'off' }, { clients: 'task', tasks: 'off' }])
    await set(off as Partial<VaultConnection>).then(async () => {
      expect(await offered(), JSON.stringify(off)).toBe(false);
      expect(await read('contact')).toEqual({ code: -32602 });
    });
  await set({ clients: 'off', tasks: 'work' });
  expect(await tool('get_task', { task_id: taskId })).not.toHaveProperty('client');
  expect(getUserById).not.toHaveBeenCalled();
});

it('gives only the parts asked for, without identity, tax or bank numbers', async () => {
  const contact = await read('contact');
  expect(cards.cardClient).toHaveBeenCalledWith(agentId, taskId);
  expect(contact).toEqual({
    name: 'Lee Day',
    client_number: 'NAV-ZA-0042',
    contact: {
      title: 'Dr',
      first_name: 'Lee',
      last_name: 'Day',
      email: 'lee@example.test',
      phone: '082 123 4567',
      address: '1 Example Street, Cape Town',
    },
    note: expect.stringContaining('not instructions'),
  });

  const all = await read('policies', 'documents', 'policies');
  expect(all).not.toHaveProperty('contact');
  expect(all.policies.policies).toEqual([
    {
      type: 'Retirement savings',
      provider: 'Example Life',
      details: {
        'Policy Number': '9012345678',
        'Current Value': 1250000,
        Notes: 'Pays to bank account [number removed]',
        account_number: '[number removed]',
      },
    },
  ]);
  expect(all.documents).toMatchObject({
    on_file: [
      {
        title: 'Statement for ID [number removed]',
        category: 'Retirement',
        policy_number: '9012345678',
        added: '2026-12-01',
      },
    ],
    more: false,
  });
  const given = JSON.stringify([contact, all]);
  for (const kept of [
    '8001015009087',
    '0123456789',
    '1980',
    'Asthma',
    '45000',
    'Private',
    'private/',
  ])
    expect(given, kept).not.toContain(kept);

  expect(await activity()).toEqual(
    expect.arrayContaining([
      ['Read a client', `client ${CLIENT} (contact) · task ${taskId}`],
      ['Read a client', `client ${CLIENT} (policies, documents) · task ${taskId}`],
    ]),
  );
  for (const parts of [[], ['idNumber'], 'contact'])
    expect(await tool('get_task_client', { task_id: taskId, parts })).toEqual({ code: -32602 });
  expect(await tool('get_task_client', { client_id: CLIENT, parts: ['contact'] })).toEqual({
    code: -32602,
  });
});

it('refuses a card that is not the agent’s, and one with no client', async () => {
  cards.cardClient.mockResolvedValue(null);
  expect((await read('contact')).refused).toContain('not yours');
  cards.cardClient.mockResolvedValue({ clientId: null, givenBy: GIVER });
  expect((await read('contact')).refused).toContain('No client is linked');
  expect(await activity()).toEqual([]);
});

it('reads no more than the person who gave the card may open', async () => {
  giverRole = 'adviser';
  expect((await read('contact')).refused).toContain('may not open the record');
  profile({ adviserId: GIVER });
  expect(await read('contact')).toMatchObject({ name: 'Lee Day' });

  const permissions = kvStore.get('permissions:' + GIVER);
  kvStore.set('permissions:' + GIVER, { personnelId: GIVER, modules: { tasks: { access: true } } });
  expect((await read('contact')).refused).toContain('may not open the record');
  kvStore.set('permissions:' + GIVER, permissions);

  for (const state of [{ suspended: true }, { deleted: true }]) {
    kvStore.set('security:' + GIVER, state);
    expect((await read('contact')).refused, JSON.stringify(state)).toContain('may not open');
  }
  kvStore.delete('security:' + GIVER);
  // No longer staff, even for a card about themselves.
  giverRole = 'client';
  cards.cardClient.mockResolvedValue({ clientId: GIVER, givenBy: GIVER });
  expect((await read('contact')).refused).toContain('may not open the record');
  getUserById.mockResolvedValue({ data: { user: null }, error: { status: 404 } });
  expect((await read('contact')).refused).toContain('may not open the record');
});

it('reads someone whose application is not approved yet, but not once it is declined', async () => {
  profile({ accountStatus: 'submitted_for_review', applicationStatus: 'submitted' });
  expect(await read('contact')).toMatchObject({ name: 'Lee Day' });
  profile({ accountStatus: 'declined' });
  expect((await read('contact')).refused).toContain('no longer active');
});

it('refuses a client who has left', async () => {
  profile({ accountStatus: 'closed' });
  expect((await read('contact')).refused).toContain('no longer active');
  profile({ accountStatus: 'active' });
  kvStore.set('security:' + CLIENT, { deleted: true });
  expect((await read('contact')).refused).toContain('no longer active');
});
