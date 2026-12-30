import type { Context, Next } from 'hono';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';

const from = vi.hoisted(() => vi.fn());
const caller = vi.hoisted(() => ({ role: 'adviser' }));
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ from }) }));
vi.mock('../auth-mw.ts', () => ({
  requireAuth: async (c: Context, next: Next) => {
    c.set('userId', 'u1');
    c.set('userRole', caller.role);
    await next();
  },
}));
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
vi.stubGlobal('Deno', { env: { get: () => 'test' } });
const app = (await import('../calendar-routes.ts')).default;
afterAll(() => {
  vi.unstubAllGlobals();
});
beforeEach(() => {
  from.mockReset();
  caller.role = 'adviser';
});

// The service awaits list and delete queries directly and asks for one row with
// single() or, where there may be none, maybeSingle().
function result(data: unknown, error: unknown = null) {
  const chain = () => vi.fn().mockReturnThis();
  const query = Object.assign(Promise.resolve({ data, error }), {
    select: chain(),
    insert: chain(),
    update: chain(),
    delete: chain(),
    eq: chain(),
    or: chain(),
    gte: chain(),
    lte: chain(),
    in: chain(),
    single: chain(),
    maybeSingle: chain(),
  });
  from.mockReturnValueOnce(query);
  return query;
}

async function request(path: string, method = 'GET', body?: unknown, status = 200) {
  const response = await app.request('/' + path, { method, body: JSON.stringify(body) });
  expect(response.status).toBe(status);
  return response.json();
}
const start = '2026-11-17T10:00:00.000Z';
const end = '2026-11-17T11:00:00.000Z';
const event = { title: 'Review', start_at: start, end_at: end };
const attendees = { c1: { name: 'Sam', email: 'sam@example.test' }, c2: { name: 'Lee' } };
const linked = { ...event, id: 'e1', client_id: 'c1', attendees };
const reminder = { title: 'Call back', type: 'follow_up', due_at: end };
const scope = 'assignee_id.eq.u1,created_by.eq.u1';

it.each(['client', 'partner', ''])(
  'refuses the role "%s": the morning email is made from this calendar',
  async (role) => {
    caller.role = role;
    await request('events', 'POST', event, 403);
    await request('events/e1', 'PUT', { title: 'Mine' }, 403);
    await request('reminders', 'POST', reminder, 403);
    expect(from).not.toHaveBeenCalled();
  },
);

it.each(['super_admin', 'super-admin', 'admin', 'paraplanner', 'compliance'])(
  'admits staff with the role "%s"',
  async (role) => {
    caller.role = role;
    result([]);
    expect(await request('events')).toEqual([]);
  },
);

it('combines event filters with ownership and resolves only the linked attendee', async () => {
  const query = result([linked]);
  const params = new URLSearchParams({
    start,
    end,
    eventTypes: 'meeting,review',
    eventStatuses: 'scheduled,completed',
    search: 'Sam',
    clientId: 'c1',
  });
  const rows = await request('events?' + params);
  expect(from).toHaveBeenCalledWith('events');
  expect(query.eq).toHaveBeenCalledWith('created_by', 'u1');
  expect(query.or).toHaveBeenCalledWith('title.ilike."%Sam%",description.ilike."%Sam%"');
  // A series that began before the window can have meetings in it.
  expect(query.or).toHaveBeenCalledWith(`start_at.gte."${start}",recurrence_rule.not.is.null`);
  expect(query.lte).toHaveBeenCalledWith('start_at', end);
  expect(query.in).toHaveBeenCalledWith('event_type', ['meeting', 'review']);
  expect(query.in).toHaveBeenCalledWith('status', ['scheduled', 'completed']);
  expect(rows[0].client).toEqual({ id: 'c1', full_name: 'Sam', email: 'sam@example.test' });
});

it.each([
  ['c1', ['e1']],
  ['c2', ['e1']],
  ['c3', ['e2']],
  ['c4', []],
])('finds the events of client %s, whether first on them or not', async (clientId, ids) => {
  result([linked, { ...event, id: 'e2', client_id: 'c3', attendees: null }]);
  const rows: { id: string }[] = await request('events?clientId=' + clientId);
  expect(rows.map((row) => row.id)).toEqual(ids);
});

it('searches for words with a comma, a bracket or a quote in them', async () => {
  const query = result([]);
  await request('events?' + new URLSearchParams({ search: 'Smith, J (the "new" will)' }));
  // Unquoted, the comma would start a new condition and the database refuses the search.
  const words = '"%Smith, J (the \\"new\\" will)%"';
  expect(query.or).toHaveBeenCalledWith(`title.ilike.${words},description.ilike.${words}`);
});

it('applies creation defaults and recomputes the attendee count when linking clients', async () => {
  const create = result({ ...event, id: 'e1' });
  await request('events', 'POST', { ...event, created_by: 'other' });
  expect(create.insert).toHaveBeenCalledWith(
    expect.objectContaining({
      created_by: 'u1',
      event_type: 'meeting',
      location_type: 'virtual',
      status: 'scheduled',
      attendees: {},
      attendee_count: 0,
    }),
  );
  const check = result(event);
  const change = result(linked);
  const updated = await request('events/e1', 'PUT', {
    attendees,
    client_id: 'c1',
    created_by: 'other',
  });
  expect(updated.client.full_name).toBe('Sam');
  expect(change.update).toHaveBeenCalledWith({ attendees, client_id: 'c1', attendee_count: 2 });
  for (const query of [check, change]) {
    expect(query.eq).toHaveBeenCalledWith('created_by', 'u1');
    expect(query.eq).toHaveBeenCalledWith('id', 'e1');
  }
});

it('keeps reminder assignment local and permits only creator or assignee access', async () => {
  const create = result({ ...reminder, id: 'r1' });
  await request('reminders', 'POST', { ...reminder, assignee_id: 'other' });
  expect(create.insert).toHaveBeenCalledWith(
    expect.objectContaining({
      created_by: 'u1',
      assignee_id: 'u1',
      priority: 'medium',
      tags: [],
      status: 'pending',
    }),
  );
  expect(from).toHaveBeenCalledWith('reminders');
  const list = result([reminder]);
  expect(await request('reminders?status=pending')).toEqual([reminder]);
  expect(list.eq).toHaveBeenCalledWith('status', 'pending');
  const check = result(reminder);
  const change = result({ ...reminder, status: 'completed' });
  await request('reminders/r1', 'PUT', { status: 'completed', assignee_id: 'other' });
  expect(change.update).toHaveBeenCalledWith({ status: 'completed' });
  for (const query of [list, check, change]) expect(query.or).toHaveBeenCalledWith(scope);
});

it.each(['events', 'reminders'])(
  'blocks edits to inaccessible %s before writing',
  async (table) => {
    const lookup = result(null);
    const response = await request(table + '/x', 'PUT', { title: 'Revised' }, 404);
    expect(response.code).toBe('NOT_FOUND');
    expect(from).toHaveBeenCalledOnce();
    expect(lookup.eq).toHaveBeenCalledWith('id', 'x');
    expect(lookup.update).not.toHaveBeenCalled();
  },
);

it.each(['events', 'reminders'])(
  'tells a missing entry in %s from one that could not be read',
  async (table) => {
    const lookup = result(null, { message: 'canceling statement due to statement timeout' });
    const answer = await request(table + '/x', 'PUT', { title: 'Revised' }, 500);
    expect(JSON.stringify(answer)).not.toContain('statement');
    expect(lookup.update).not.toHaveBeenCalled();
  },
);

it.each(['events', 'reminders'])(
  'checks visibility before deleting from %s and scopes the delete itself',
  async (table) => {
    result(null);
    expect(await request(table + '/x', 'DELETE', undefined, 404)).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(from).toHaveBeenCalledOnce();
    result({ id: 'x' });
    const remove = result(null);
    expect(await request(table + '/x', 'DELETE')).toEqual({ success: true });
    expect(remove.delete).toHaveBeenCalledOnce();
    expect(remove.eq).toHaveBeenCalledWith('id', 'x');
    if (table === 'events') expect(remove.eq).toHaveBeenCalledWith('created_by', 'u1');
    else expect(remove.or).toHaveBeenCalledWith(scope);
  },
);

it.each([
  ['POST', 'events', { ...event, end_at: start }, 'end_at'],
  ['PUT', 'events/e1', { title: '' }, 'title'],
  ['POST', 'reminders', { ...reminder, due_at: 'tomorrow' }, 'due_at'],
  ['PUT', 'reminders/r1', { status: 'unknown' }, 'status'],
] as const)(
  'rejects invalid %s %s data before any database call',
  async (method, path, body, field) => {
    const response = await request(path, method, body, 400);
    expect(response.errors[field]).toHaveLength(1);
    expect(from).not.toHaveBeenCalled();
  },
);

it.each([
  ['events', event],
  ['reminders', reminder],
] as const)('reports stale client links on %s writes', async (table, body) => {
  const failure = { code: '23503', message: 'client_id foreign key' };
  result(null, failure);
  const created = await request(table, 'POST', { ...body, client_id: 'removed' }, 400);
  expect(created.error).toContain('selected client could not be linked');
  result(body);
  result(null, failure);
  const updated = await request(table + '/x', 'PUT', { client_id: 'removed' }, 400);
  expect(updated.code).toBe('VALIDATION_ERROR');
});

it('tolerates a missing reminders table but reports other database failures', async () => {
  result(null, { code: '42P01' });
  expect(await request('reminders')).toEqual([]);
  result(null, { code: '08006' });
  await request('reminders', 'GET', undefined, 500);
  result(null);
  expect(await request('events')).toEqual([]);
});
