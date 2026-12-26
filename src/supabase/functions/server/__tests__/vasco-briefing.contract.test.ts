// @vitest-environment node
/** Exercise the staff tools through the SDK, with a one-row response cap. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CalendarService } from '../calendar-service.ts';
import { calendarTool, practiceOverviewTool, type CalendarReader } from '../vasco-tools.ts';
import { getHandoffs } from '../vasco-analytics-service.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../vasco-rag-service.ts', () => ({ retrieveContext: vi.fn() }));

const transport = vi.hoisted(() => vi.fn());
vi.mock('../supabase-sdk.ts', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  return {
    createClient: () =>
      createClient('https://example.invalid', 'test', {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: transport },
      }),
  };
});
beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  transport.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const staff = { id: 'staff', name: 'Adviser', role: 'admin' };
const now = () => new Date('2027-01-11T09:00:00Z');
const agenda = (days = 1) =>
  calendarTool(staff, async () => new CalendarService() as unknown as CalendarReader, now).run({
    days,
  });
const series = {
  id: 'weekly',
  title: 'Review',
  start_at: '2027-01-04T08:00:00Z',
  end_at: '2027-01-04T08:30:00Z',
  recurrence_rule: JSON.stringify({ frequency: 'weekly', interval: 1, endDate: '2027-01-18' }),
};
function page(rows: unknown[], count: number, offset = 0) {
  const range = rows.length ? offset + '-' + (offset + rows.length - 1) : '*';
  return Response.json(rows, { headers: { 'Content-Range': range + '/' + count } });
}
const unavailable = () => Response.json({ code: '42P01', message: 'unavailable' }, { status: 404 });

it('includes the final weekly occurrence, pages reminders and keeps every query scoped to the asker', async () => {
  const requests: URL[] = [];
  transport.mockImplementation(async (url: string) => {
    const request = new URL(url);
    requests.push(request);
    const offset = Number(request.searchParams.get('offset') || 0);
    if (request.pathname.endsWith('/events')) return page([series], 1);
    return page(
      [
        offset
          ? { id: 'r2', title: 'Call', due_at: '2027-01-11T05:00:00Z', status: 'pending' }
          : { id: 'r1', title: 'Done', due_at: '2027-01-10T05:00:00Z', status: 'completed' },
      ],
      2,
      offset,
    );
  });
  expect(await agenda(15)).toMatchObject({
    events: [
      { title: 'Review', starts: '2027-01-11T08:00:00.000Z', ends: '2027-01-11T08:30:00.000Z' },
      { title: 'Review', starts: '2027-01-18T08:00:00.000Z', ends: '2027-01-18T08:30:00.000Z' },
    ],
    reminders: [{ title: 'Call', overdue: true }],
  });
  expect(requests).toHaveLength(3);
  for (const { pathname, searchParams: q } of requests) {
    if (pathname.endsWith('/events')) {
      expect(q.get('created_by')).toBe('eq.staff');
      expect(q.get('or')).toBe('(start_at.gte."2027-01-10T22:00:00.000Z",recurrence_rule.neq."")');
      expect(q.get('start_at')).toBe('lt.2027-01-25T22:00:00.000Z');
    } else {
      expect(q.get('or')).toBe('(assignee_id.eq.staff,created_by.eq.staff)');
      expect(q.get('due_at')).toBe('lt.2027-01-25T22:00:00.000Z');
      expect(q.get('order')).toBe('due_at.asc,id.asc');
    }
  }
});

it('keeps midnight at the start of the window and excludes midnight at the end', async () => {
  const times = ['2027-01-10T22:00:00Z', '2027-01-11T22:00:00Z'];
  const tool = calendarTool(
    staff,
    async () => ({
      getEvents: async () => times.map((start_at) => ({ start_at })),
      getReminders: async () => times.map((due_at) => ({ due_at })),
    }),
    now,
  );
  expect(await tool.run({ days: 1 })).toMatchObject({
    events: [{ starts: times[0] }],
    reminders: [{ due: times[0] }],
  });
});

it('keeps the meeting and distinguishes missing reminders from a confirmed empty list', async () => {
  let missing = false;
  transport.mockImplementation(async (url: string) =>
    new URL(url).pathname.endsWith('/events')
      ? page([series], 1)
      : missing
        ? unavailable()
        : page([], 0),
  );
  expect(await agenda()).toMatchObject({ events: [{ title: 'Review' }], reminders: [] });
  missing = true;
  expect(await agenda()).toMatchObject({
    events: [{ title: 'Review' }],
    reminders: { error: expect.any(String) },
  });
});

const overview = () =>
  practiceOverviewTool({
    dashboard: async () => ({ clients: 2 }),
    newLeads: async () => (await getHandoffs('new')).map((row) => ({ ...row })),
  }).run({});

it('reads all matching callback pages newest first and rejects a partial count', async () => {
  const row = (id: number) => ({
    key: 'vasco:handoff:' + id,
    value: {
      id: String(id),
      name: 'Lead ' + id,
      status: 'new',
      createdAt: '2027-01-0' + id,
      email: 'private@example.test',
    },
  });
  const requests: URL[] = [];
  let failure = false;
  transport.mockImplementation(async (url: string) => {
    const request = new URL(url);
    requests.push(request);
    if (!request.searchParams.getAll('key').includes('gt.vasco:handoff:1'))
      return page([row(1)], 2);
    return failure ? unavailable() : page([row(2)], 1);
  });
  expect((await getHandoffs('new')).map((lead) => lead.id)).toEqual(['2', '1']);
  expect(await overview()).toEqual({
    dashboard: { clients: 2 },
    websiteLeadsAwaitingContact: {
      count: 2,
      latest: [
        { name: 'Lead 2', received: '2027-01-02' },
        { name: 'Lead 1', received: '2027-01-01' },
      ],
    },
  });
  for (const { searchParams: q } of requests) {
    expect(q.get('order')).toBe('key.asc');
    expect(q.get('value->>status')).toBe('eq.new');
    expect(q.getAll('key')).toEqual(
      expect.arrayContaining(['gte.vasco:handoff:', 'lt.vasco:handoff:\uffff']),
    );
  }
  failure = true;
  await expect(getHandoffs('new')).rejects.toThrow();
  expect(await overview()).toEqual({
    dashboard: { clients: 2 },
    websiteLeadsAwaitingContact: { error: expect.any(String) },
  });
  transport.mockImplementation(async () => page([], 0));
  expect(await overview()).toMatchObject({ websiteLeadsAwaitingContact: { count: 0, latest: [] } });
});
