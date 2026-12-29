// @vitest-environment node
/**
 * A submission and the task that handles it: how the task is made, who gets it,
 * and how the submission (and the client's own list in the portal) follows it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
const { rpc, clientBook, mayDo } = vi.hoisted(() => ({
  rpc: vi.fn(),
  clientBook: vi.fn(),
  mayDo: vi.fn(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ rpc }) }));
vi.mock('../task-client.ts', () => ({ clientBook }));
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: { hasCapability: mayDo },
}));
vi.mock('../rateLimiter.ts', () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn().mockResolvedValue(true),
  sendContactFormAdminNotification: vi.fn().mockResolvedValue(true),
  sendContactFormAcknowledgment: vi.fn().mockResolvedValue(true),
  createEmailTemplate: (body: string) => body,
  getFooterSettings: async () => ({}),
}));
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAuth: makeRoleGate(['client', 'admin'], 'AUTH', 'client'),
    requireAdmin: makeRoleGate(['admin'], 'FORBIDDEN'),
  };
});

import { setIfAbsent } from '../kv_store.tsx';
import portal from '../client-portal-routes.ts';
import submissions from '../submissions-routes.ts';
import { submissionsService } from '../submissions-service.ts';
import { createHandoff } from '../vasco-analytics-service.ts';
import vasco from '../vasco-routes.ts';

const STAFF = '11111111-1111-4111-8111-111111111111';
const ADVISER = '22222222-2222-4222-8222-222222222222';
const CLIENT = '33333333-3333-4333-8333-333333333333';
type Row = Record<string, unknown>;

const stored = (prefix: string) =>
  [...kvStore.entries()].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value as Row);
const taskRows = () => stored('task:');
const links = () =>
  rpc.mock.calls.filter(([name]) => name === 'set_task_client').map(([, args]) => args as Row);

function person(id: string, firstName: string, lastName: string) {
  const email = `${firstName}@navigatewealth.co`.toLowerCase();
  kvStore.set('personnel:profile:' + id, {
    id,
    firstName,
    lastName,
    email,
    status: 'active',
    role: 'admin',
  });
  kvStore.set('permissions:' + id, {
    personnelId: id,
    modules: { tasks: { access: true } },
  });
}

async function call(path: string, options: RequestOptions = {}, status = 200) {
  const res = await request(submissions, path, { user: STAFF, ...options });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(status);
  return body;
}
const contactForm = () =>
  submissionsService.create({
    type: 'contact',
    sourceChannel: 'website_form',
    submitterName: 'Thandi Nkosi',
    submitterEmail: 'thandi@example.com',
    payload: {
      service: 'retirement-planning',
      message: 'Please send my latest statement.',
      phone: '082 555 0187',
      contactFormId: 'internal-1',
    },
  });
const makeTask = (id: string, status = 201) => call(`/${id}/task`, { method: 'POST' }, status);
/** What the To-Do board does to the card. */
const setTask = (id: string, fields: Row) =>
  kvStore.set('task:' + id, { ...(kvStore.get('task:' + id) as Row), ...fields });

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  rpc.mockResolvedValue({ data: true, error: null });
  clientBook.mockResolvedValue([]);
  mayDo.mockResolvedValue(true);
  person(STAFF, 'Shawn', 'Daly');
});

describe('Make a task', () => {
  it('puts what they sent on a card that belongs to whoever made it', async () => {
    const { id } = await contactForm();
    const { data, made } = await makeTask(id);
    const [task] = taskRows();
    expect(taskRows()).toHaveLength(1);
    expect({ data, made }).toMatchObject({
      made: true,
      data: { id, status: 'new', task: { id: task.id, status: 'new' } },
    });
    expect(task).toMatchObject({
      title: 'Contact form from Thandi Nkosi: Retirement planning',
      status: 'new',
      assignee_id: STAFF,
      assigned_by: STAFF,
      created_by: STAFF,
      category: 'client',
      due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      source: { kind: 'submission', ref: id },
    });
    expect(task.description).toContain('Message: Please send my latest statement.');
    expect(task.description).toContain('They were not signed in');
    expect(task.description).toContain(`/admin?module=submissions&id=${id}`);
  });

  it('names the product of a quote once', async () => {
    const quote = { service: 'medical-aid', productName: 'Medical Aid', stage: 'full' };
    const { id } = await submissionsService.create({
      type: 'quote',
      sourceChannel: 'website_form',
      submitterName: 'Thandi Nkosi',
      payload: { ...quote, productDetails: { health: { has_chronic_conditions: 'Yes' } } },
    });
    await makeTask(id);
    const [task] = taskRows();
    expect(task.title).toBe('Quote request from Thandi Nkosi: Medical Aid');
    expect(task.description).toContain('WHAT THEY SENT\nProduct: Medical Aid\n\nHow to reach them');
  });

  it('leaves contact details and internal numbers on the submission', async () => {
    await makeTask((await contactForm()).id);
    const text = JSON.stringify(taskRows());
    for (const hidden of ['082 555', 'thandi@example.com', 'internal-1'])
      expect(text).not.toContain(hidden);
  });

  it('links the card to the client whose address it came from', async () => {
    clientBook.mockResolvedValue([{ id: CLIENT, signInEmail: 'thandi@example.com' }]);
    await makeTask((await contactForm()).id);
    expect(links()).toEqual([
      expect.objectContaining({ p_task: taskRows()[0].id, p_client: CLIENT, p_actor: STAFF }),
    ]);
  });

  it('still makes the card when the client list cannot be read', async () => {
    clientBook.mockRejectedValue(new Error('down'));
    await makeTask((await contactForm()).id);
    expect(taskRows()).toHaveLength(1);
    expect(links()).toEqual([]);
  });

  it('makes one card, however often and however fast it is asked', async () => {
    const { id } = await contactForm();
    const ask = async () =>
      (await request(submissions, `/${id}/task`, { method: 'POST', user: STAFF })).json();
    const answers = await Promise.all([ask(), ask(), ask()]);
    expect(answers.filter(({ made }) => made)).toHaveLength(1);
    expect((await makeTask(id, 200)).made).toBe(false);
    expect(taskRows()).toHaveLength(1);
    expect(links().length).toBeLessThanOrEqual(1);
  });

  it('needs To-Do permission to create, and a submission that exists', async () => {
    const { id } = await contactForm();
    await makeTask('sub_none', 404);
    mayDo.mockResolvedValue(false);
    await makeTask(id, 403);
    expect(mayDo).toHaveBeenCalledWith(STAFF, 'tasks', 'create');
    await call(`/${id}/task`, { method: 'POST', as: 'client' }, 403);
    expect(taskRows()).toEqual([]);
  });
});

describe('a submission follows its task', () => {
  it.each([
    [{ status: 'new' }, 'new'],
    [{ status: 'in_progress' }, 'pending'],
    [{ status: 'waiting_client' }, 'pending'],
    [{ status: 'awaiting_approval' }, 'pending'],
    [{ status: 'completed', completed_at: '2026-12-25T08:00:00Z' }, 'completed'],
    [{ status: 'archived', completed_at: '2026-12-25T08:00:00Z' }, 'completed'],
    [{ status: 'archived', completed_at: null }, 'archived'],
  ])('%o reads as %s', async (fields, status) => {
    const { id } = await contactForm();
    const { data } = await makeTask(id);
    setTask(data.task.id, fields);
    expect((await call('/' + id)).data).toMatchObject({ status, task: { status: fields.status } });
    expect((await call('/?status=' + status)).data).toHaveLength(1);
    expect((await call('/count/new')).count).toBe(status === 'new' ? 1 : 0);
  });

  it('opens again when the task is sent back, and waits again when it is deleted', async () => {
    const { id } = await contactForm();
    const { data } = await makeTask(id);
    setTask(data.task.id, { status: 'completed' });
    setTask(data.task.id, { status: 'in_progress' });
    expect((await call('/' + id)).data.status).toBe('pending');
    kvStore.delete('task:' + data.task.id);
    const waiting = (await call('/' + id)).data;
    expect(waiting).toMatchObject({ status: 'new' });
    expect(waiting).not.toHaveProperty('task');
    expect((await makeTask(id)).made).toBe(true);
  });

  it('is not moved by hand while it has a task, but can be before', async () => {
    const { id } = await contactForm();
    const patch = (body: Row, status = 200) => call('/' + id, { method: 'PATCH', body }, status);
    expect((await patch({ status: 'pending' })).data.status).toBe('pending');
    await makeTask(id);
    expect((await patch({ status: 'completed' }, 409)).error).toMatch(/task/);
    expect((await patch({ notes: 'Called back' })).data).toMatchObject({
      notes: 'Called back',
      task: { status: 'new' },
    });
    await call('/sub_none', { method: 'PATCH', body: { notes: 'x' } }, 404);
  });

  it('keeps both of two changes saved at the same moment', async () => {
    const { id } = await contactForm();
    await Promise.all([
      submissionsService.update(id, { notes: 'Called back' }),
      submissionsService.update(id, { taskId: 'task-1' }),
      submissionsService.update(id, { assignedTo: 'Lerato' }),
    ]);
    expect(kvStore.get('submission:' + id)).toMatchObject({
      notes: 'Called back',
      taskId: 'task-1',
      assignedTo: 'Lerato',
    });
  });
});

describe('a change request from the portal', () => {
  const body = {
    holdingId: 'p1',
    clientName: 'Ayesha Patel',
    service: 'retirement-planning',
    serviceLabel: 'Retirement Planning',
    provider: 'Allan Gray',
    productName: 'Retirement Annuity',
    policyNumber: 'AGRA-1',
    changeType: 'bank_account_change',
    changeTypeLabel: 'New bank details',
    additionalNotes: 'From March.',
  };
  const send = () =>
    request(portal, '/change-requests', { user: CLIENT, method: 'POST', body: body });
  const mine = async () =>
    (await (await request(portal, '/change-requests', { user: CLIENT })).json()).data as Row[];
  beforeEach(() => {
    kvStore.set('policies:client:' + CLIENT, [{ id: 'p1' }]);
    kvStore.set(`user_profile:${CLIENT}:personal_info`, { adviserId: ADVISER });
  });

  it('makes its own card, linked to the client and unassigned when nobody looks after them', async () => {
    kvStore.set(`user_profile:${CLIENT}:personal_info`, {});
    expect((await send()).status).toBe(201);
    const [task] = taskRows();
    expect(task).toMatchObject({
      title: 'Change request from Ayesha Patel: New bank details',
      assignee_id: null,
      created_by: 'submissions',
      source: { kind: 'submission', ref: stored('submission:')[0].id },
    });
    expect(task.description).toContain('Policy number: AGRA-1');
    expect(task.description).toContain('Their note: From March.');
    // The portal sends the service twice, by name and as in its address.
    expect(task.description.match(/Service: .*/g)).toEqual(['Service: Retirement Planning']);
    expect(task.description).not.toContain('not signed in');
    expect(task.description).not.toContain(CLIENT);
    expect(links()).toEqual([expect.objectContaining({ p_task: task.id, p_client: CLIENT })]);
    expect(clientBook).not.toHaveBeenCalled();
  });

  it('goes to the client’s adviser when they use To-Do', async () => {
    person(ADVISER, 'Lerato', 'Molefe');
    await send();
    expect(taskRows()[0]).toMatchObject({ assignee_id: ADVISER, assignee_initials: 'LM' });
    kvStore.set('permissions:' + ADVISER, { personnelId: ADVISER, modules: {} });
    await send();
    expect(taskRows().map((task) => task.assignee_id)).toEqual([ADVISER, null]);
  });

  it('shows the client where the work is, and nothing about the task', async () => {
    await send();
    const task = String(taskRows()[0].id);
    const status = async () => (await mine())[0].status;
    expect(await status()).toBe('new');
    setTask(task, { status: 'awaiting_approval' });
    expect(await status()).toBe('pending');
    setTask(task, { status: 'completed' });
    expect(await status()).toBe('completed');
    expect(JSON.stringify(await mine())).not.toContain(task);
  });

  it('is still received when no card can be made', async () => {
    vi.mocked(setIfAbsent).mockRejectedValueOnce(new Error('down'));
    expect((await send()).status).toBe(201);
    expect(stored('submission:')).toHaveLength(1);
    expect(taskRows()).toEqual([]);
  });
});

describe('a hand-off from Ask Vasco on the website', () => {
  const handOff = {
    sessionId: 's1',
    name: 'Grace Mokoena',
    email: 'grace@example.com',
    phone: '082 555 0211',
    topic: 'Retiring at 60',
    conversationSummary: 'Can I still retire at 60?',
  };

  it('makes its own card, due the next working day', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T09:00:00Z') });
    try {
      await createHandoff(handOff);
    } finally {
      vi.useRealTimers();
    }
    const [task] = taskRows();
    expect(stored('submission:')).toEqual([
      expect.objectContaining({ sourceChannel: 'ask_vasco', taskId: task.id }),
    ]);
    expect(task).toMatchObject({
      title: 'Ask Vasco hand-off from Grace Mokoena: Retiring at 60',
      priority: 'high',
      due_date: '2026-12-21',
      assignee_id: null,
    });
    expect(task.description).toContain('They were not signed in');
  });

  it('stops anyone filling the board with them', async () => {
    const send = async (email: string) => {
      const body = { ...handOff, email };
      return (await request(vasco, '/handoff', { method: 'POST', auth: false, body })).status;
    };
    for (let i = 0; i < 5; i++) expect(await send(handOff.email)).toBe(200);
    expect(await send(handOff.email.toUpperCase())).toBe(429);
    expect(taskRows()).toHaveLength(5);
  });

  it('takes nothing but words', async () => {
    for (const change of [{ email: ['a@example.com'] }, { name: { first: 'A' } }, { topic: ' ' }]) {
      const body = { ...handOff, ...change };
      const sent = await request(vasco, '/handoff', { method: 'POST', auth: false, body });
      expect(sent.status).toBe(400);
    }
    expect(stored('submission:')).toEqual([]);
  });

  it('is not taken for staff when the public form says so', async () => {
    const body = { type: 'contact', sourceChannel: 'admin', payload: { message: 'Hi' } };
    const { data } = await call('/', { method: 'POST', auth: false, body }, 201);
    await call(`/${data.id}/task`, { method: 'POST' }, 201);
    expect(taskRows()[0].description).toMatch(/^Sent on the website .*\nThey were not signed in/);
  });

  it('cannot be claimed through the public form', async () => {
    const body = { type: 'contact', sourceChannel: 'ask_vasco', payload: {} };
    await call('/', { method: 'POST', auth: false, body }, 400);
    expect(stored('submission:')).toEqual([]);
  });
});
