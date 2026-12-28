/**
 * vasco-tools.ts — what Vasco can look up.
 *
 * Each tool is driven the way the model drives it: with a bag of arguments
 * that may be missing, null or wrong. A tool must answer something useful in
 * every case, because its answer is what the model reasons from.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const rag = vi.hoisted(() => ({ retrieveContext: vi.fn(async () => [] as unknown[]) }));
vi.mock('../vasco-rag-service.ts', () => rag);
const manual = vi.hoisted(() => ({ searchManual: vi.fn() }));
vi.mock('../repositories/operating-manual.ts', () => manual);

const record = vi.hoisted(() => ({
  loadClientRecord: vi.fn(async (clientId: string, sections: string[]) => ({ clientId, sections })),
}));
vi.mock('../vasco-client-record.ts', async (original) => ({
  ...(await original<typeof import('../vasco-client-record.ts')>()),
  loadClientRecord: record.loadClientRecord,
}));
vi.mock('../client-portal-service.ts', () => ({ getPortfolioSummary: vi.fn() }));

const book = vi.hoisted(() => ({
  loadBookDirectory: vi.fn(async () => [
    { id: 'c1', name: 'Lerato Mokoena', email: 'lerato@example.co.za', relationship: 'Client' },
    { id: 'c2', name: 'Lerato Dlamini', email: 'ld@example.co.za', relationship: 'Applicant' },
    { id: 'c3', name: '', email: 'pieter@example.co.za', relationship: 'Client' },
  ]),
  queryBook: vi.fn(async (query: unknown) => ({ asked: query })),
  getBookOpportunities: vi.fn(async (options: { adviser?: string | null }) => ({
    adviser: options.adviser ?? null,
    opportunities: [
      {
        id: 'approaching-retirement',
        title: 'Within ten years of retirement, with retirement funds here',
        conversation: 'Why it matters.',
        sizeLabel: 'Retirement assets',
        people: 7,
        size: 21_000_000,
        notAssessed: 2,
        needs: 'a date of birth',
        clients: Array.from({ length: 7 }, (_, index) => ({
          clientId: `c${index + 1}`,
          name: `Client ${index + 1}`,
          adviser: 'Thandi Nkosi',
          size: 3_000_000,
          detail: 'Age 58 · R 3 m in retirement funds',
        })),
      },
      {
        id: 'no-life-cover',
        title: 'No life cover on record',
        conversation: 'Why it matters.',
        sizeLabel: null,
        people: 0,
        size: 0,
        notAssessed: 0,
        needs: 'a date of birth',
        clients: [],
      },
    ],
    note: 'Screens, not needs analyses.',
  })),
  getClientOpportunities: vi.fn(async (clientId: string) =>
    clientId === 'c1'
      ? {
          clientId,
          name: 'Lerato Mokoena',
          raise: [{ id: 'no-life-cover', title: 'No life cover on record', detail: 'Age 41' }],
        }
      : clientId === 'c3'
        ? { clientId, name: 'Pieter', raise: [] }
        : null,
  ),
}));
vi.mock('../book-insights-service.ts', () => book);

import { kvStore } from './helpers/contract-harness.ts';
import {
  bookStatsTool,
  calendarTool,
  clientRecordTool,
  findClientsTool,
  knowledgeTool,
  operatingManualTool,
  opportunitiesTool,
  ownRecordTool,
  platformGuideTool,
  practiceOverviewTool,
  tasksTool,
  type CalendarReader,
} from '../vasco-tools.ts';

const STAFF = { id: 'staff-1', name: 'Shawn Francisco', role: 'super_admin' };
const NOW = () => new Date('2026-12-05T10:00:00Z');

beforeEach(() => {
  kvStore.clear();
  rag.retrieveContext.mockReset();
  rag.retrieveContext.mockResolvedValue([]);
  manual.searchManual.mockReset();
  record.loadClientRecord.mockClear();
  book.queryBook.mockClear();
  book.getBookOpportunities.mockClear();
  book.getClientOpportunities.mockClear();
});

describe('every tool', () => {
  const all = [
    knowledgeTool('vasco-public'),
    operatingManualTool(),
    ownRecordTool('c1', 'you'),
    findClientsTool(),
    clientRecordTool(),
    bookStatsTool(),
    opportunitiesTool(),
    tasksTool(STAFF),
    calendarTool(STAFF, async () => ({ getEvents: async () => [], getReminders: async () => [] })),
    practiceOverviewTool({ dashboard: async () => ({}), newLeads: async () => [] }),
    platformGuideTool(),
  ];

  it('declares a strict schema: every property required, nothing extra allowed', () => {
    const check = (schema: Record<string, unknown>) => {
      if (schema.type !== 'object') return;
      const properties = schema.properties as Record<string, Record<string, unknown>>;
      expect(schema.additionalProperties).toBe(false);
      expect(schema.required).toEqual(Object.keys(properties));
      for (const property of Object.values(properties)) {
        check(property);
        if (property.items) check(property.items as Record<string, unknown>);
      }
    };
    for (const tool of all) check(tool.parameters);
  });

  it('has a name the API accepts, and words for the person and for AI Management', () => {
    for (const tool of all) {
      expect(tool.name).toMatch(/^[a-z_]+$/);
      expect(tool.status.length).toBeGreaterThan(5);
      expect(tool.label.length).toBeGreaterThan(5);
      expect(tool.description.length).toBeGreaterThan(40);
    }
    expect(new Set(all.map((tool) => tool.name)).size).toBe(all.length);
  });
});

describe('search_knowledge', () => {
  it('searches as the surface it was built for and labels where each passage came from', async () => {
    rag.retrieveContext.mockResolvedValue([
      { sourceType: 'article', articleTitle: 'TFSA basics', articleSlug: 'tfsa', text: 'A' },
      {
        sourceType: 'kb',
        articleTitle: 'SARS tables',
        sourceUrl: 'https://sars.gov.za',
        text: 'B',
      },
      { sourceType: 'kb', articleTitle: 'House view', text: 'C' },
    ]);

    const result = await knowledgeTool('advice-engine').run({ query: '  tfsa limit ' });

    expect(rag.retrieveContext).toHaveBeenCalledWith('tfsa limit', { agentId: 'advice-engine' });
    expect(result).toEqual({
      passages: [
        {
          source: 'TFSA basics',
          kind: 'published article',
          link: '/resources/article/tfsa',
          text: 'A',
        },
        {
          source: 'SARS tables',
          kind: 'knowledge library',
          link: 'https://sars.gov.za',
          text: 'B',
        },
        { source: 'House view', kind: 'knowledge library', text: 'C' },
      ],
    });
  });

  it('says when nothing matches or nothing was asked', async () => {
    expect(await knowledgeTool('vasco-public').run({ query: 'x' })).toMatchObject({ passages: [] });
    expect(await knowledgeTool('vasco-public').run({})).toMatchObject({
      note: 'No search words were given.',
    });
    expect(rag.retrieveContext).toHaveBeenCalledTimes(1);
  });
});

describe('search_operating_manual', () => {
  it('avoids empty or overlong searches and reports missing procedures', async () => {
    manual.searchManual.mockResolvedValue([]);
    const tool = operatingManualTool();
    for (const query of [undefined, 3, ' ', 'a'.repeat(121)]) {
      expect(await tool.run({ query })).toMatchObject({ procedures: [] });
    }
    expect(manual.searchManual).not.toHaveBeenCalled();
    expect(await tool.run({ query: 'test' })).toMatchObject({
      procedures: [],
      note: expect.stringContaining('No approved procedure'),
    });
  });

  it('returns a complete exact match when related procedures are too large together', async () => {
    const match = { title: 'New account', version: 2, steps: ['Review'], stopWhen: 'No approval' };
    manual.searchManual.mockResolvedValueOnce([
      match,
      { title: 'New account for a minor', version: 1, steps: ['x'.repeat(48_000)] },
    ]);
    expect(await operatingManualTool().run({ query: 'new account' })).toMatchObject({
      procedures: [match],
    });
  });

  it('never sends a cut-off procedure that could omit the stop conditions', async () => {
    manual.searchManual.mockResolvedValueOnce([
      { title: 'A long guide', version: 2, steps: ['x'.repeat(48_000)], stopWhen: 'No approval' },
    ]);
    expect(await operatingManualTool().run({ query: 'guide' })).toMatchObject({
      procedures: [],
      matches: [{ title: 'A long guide', version: 2 }],
    });
  });
});

describe('get_my_record', () => {
  it('reads only the client it was built for: there is no argument that names another', async () => {
    const tool = ownRecordTool('c1', 'you');

    await tool.run({ sections: ['policies'], clientId: 'c2', userId: 'c2' });

    expect(Object.keys(tool.parameters.properties as object)).toEqual(['sections']);
    expect(record.loadClientRecord).toHaveBeenCalledWith('c1', ['policies']);
  });

  it('falls back to the profile and policies when the sections are unusable', async () => {
    await ownRecordTool('c1', 'client').run({ sections: ['passwords', 7] });
    await ownRecordTool('c1', 'client').run({});

    expect(record.loadClientRecord).toHaveBeenNthCalledWith(1, 'c1', ['profile', 'policies']);
    expect(record.loadClientRecord).toHaveBeenNthCalledWith(2, 'c1', ['profile', 'policies']);
  });

  it('words its status for whoever is reading', () => {
    expect(ownRecordTool('c1', 'you').status).toBe('Reading your record');
    expect(ownRecordTool('c1', 'client').status).toBe("Reading the client's record");
  });
});

describe('find_clients and get_client_record', () => {
  it('matches every word against name and email', async () => {
    const find = findClientsTool();

    expect(await find.run({ query: 'lerato' })).toMatchObject({
      matches: [{ clientId: 'c1' }, { clientId: 'c2' }],
    });
    expect(await find.run({ query: 'Mokoena Lerato' })).toMatchObject({
      matches: [{ clientId: 'c1', relationship: 'Client' }],
    });
    expect(await find.run({ query: 'pieter@' })).toMatchObject({
      matches: [{ clientId: 'c3', name: '(no name on file)' }],
    });
  });

  it('asks for more to go on, and says when nobody matches', async () => {
    expect(await findClientsTool().run({ query: 'l' })).toMatchObject({ matches: [] });
    expect(await findClientsTool().run({ query: 'zzz' })).toMatchObject({
      matches: [],
      note: expect.stringContaining('Nobody'),
    });
  });

  it('reads a record only for an id that is really on the book', async () => {
    const tool = clientRecordTool();

    expect(await tool.run({ clientId: 'c1', sections: ['policies'] })).toEqual({
      clientId: 'c1',
      sections: ['policies'],
    });
    expect(await tool.run({ clientId: 'made-up', sections: ['policies'] })).toMatchObject({
      error: expect.stringContaining('find_clients'),
    });
    expect(await tool.run({ sections: ['policies'] })).toMatchObject({ error: expect.any(String) });
    expect(record.loadClientRecord).toHaveBeenCalledTimes(1);
  });
});

describe('get_book_stats', () => {
  it('passes a clean question to the book', async () => {
    await bookStatsTool().run({
      scope: 'clients',
      groupBy: 'ageBand',
      filters: [
        { dimension: 'gender', value: ' Female ' },
        { dimension: 'shoeSize', value: '9' },
        { dimension: 'province', value: '' },
        'nonsense',
      ],
    });

    expect(book.queryBook).toHaveBeenCalledWith({
      scope: 'clients',
      groupBy: 'ageBand',
      filters: { gender: 'Female' },
    });
  });

  it('defaults to the whole book, ungrouped', async () => {
    await bookStatsTool().run({ scope: null, groupBy: 'nonsense', filters: null });

    expect(book.queryBook).toHaveBeenCalledWith({ scope: 'all', groupBy: null, filters: {} });
  });

  it('tells the model which totals and dimensions exist', () => {
    const { description } = bookStatsTool();
    expect(description).toContain('Assets under management');
    expect(description).toContain('ageBand (Age)');
  });
});

describe('find_opportunities', () => {
  type Summary = {
    opportunities: Array<{ id: string; people: number; clients: unknown[]; notListed: number }>;
    nothingFlagged: boolean;
    whereToSeeThemAll: string;
  };

  it('summarises every screen that flags someone, with the first few people', async () => {
    const answer = (await opportunitiesTool().run({
      opportunity: null,
      adviser: null,
      clientId: null,
    })) as Summary;

    expect(answer.opportunities.map((opportunity) => opportunity.id)).toEqual([
      'approaching-retirement',
    ]);
    expect(answer.opportunities[0]).toMatchObject({ people: 7, notListed: 2 });
    expect(answer.opportunities[0].clients).toHaveLength(5);
    expect(answer.nothingFlagged).toBe(false);
    expect(answer.whereToSeeThemAll).toBe('Reporting › Opportunities');
  });

  it('lists one screen in full when asked for it, even when nobody is flagged', async () => {
    const full = (await opportunitiesTool().run({
      opportunity: 'approaching-retirement',
      adviser: null,
      clientId: null,
    })) as Summary;
    expect(full.opportunities[0].clients).toHaveLength(7);
    expect(full.opportunities[0].notListed).toBe(0);

    const none = (await opportunitiesTool().run({
      opportunity: 'no-life-cover',
      adviser: null,
      clientId: null,
    })) as Summary;
    expect(none.opportunities).toHaveLength(1);
    expect(none.nothingFlagged).toBe(true);
  });

  it('passes an adviser through, and ignores a screen that does not exist', async () => {
    const answer = (await opportunitiesTool().run({
      opportunity: 'made-up',
      adviser: ' Thandi Nkosi ',
      clientId: null,
    })) as Summary;
    expect(book.getBookOpportunities).toHaveBeenCalledWith({ adviser: 'Thandi Nkosi' });
    expect(answer.opportunities).toHaveLength(1);
  });

  it('says what to raise with one client, and is plain when there is nothing or nobody', async () => {
    const tool = opportunitiesTool();
    expect(await tool.run({ opportunity: null, adviser: null, clientId: 'c1' })).toMatchObject({
      name: 'Lerato Mokoena',
      raise: [{ id: 'no-life-cover' }],
      note: expect.stringContaining('reasons to ask'),
    });
    expect(await tool.run({ opportunity: null, adviser: null, clientId: 'c3' })).toMatchObject({
      raise: [],
      note: expect.stringContaining('None of the screens'),
    });
    expect(await tool.run({ opportunity: null, adviser: null, clientId: 'nobody' })).toMatchObject({
      error: expect.stringContaining('not on the book'),
    });
    expect(book.getBookOpportunities).not.toHaveBeenCalled();
  });

  it('tells the model which screens exist', () => {
    expect(opportunitiesTool().description).toContain('approaching-retirement');
    expect(opportunitiesTool().description).toContain('not needs analyses');
  });
});

describe('list_tasks', () => {
  const seed = () => {
    const task = (id: string, extra: Record<string, unknown>) =>
      kvStore.set(`task:${id}`, {
        id,
        title: `Task ${id}`,
        status: 'new',
        priority: 'medium',
        ...extra,
      });
    task('overdue-mine', { assignee_id: 'staff-1', due_date: '2026-12-01', priority: 'high' });
    task('today-mine', {
      assigneeId: 'staff-1',
      dueDate: '2026-12-05T08:00:00Z',
      assigneeInitials: 'SF',
    });
    task('week-other', { assignee_id: 'staff-2', due_date: '2026-12-09', status: 'in_progress' });
    task('undated-mine', { assignee_id: 'staff-1' });
    task('done-mine', { assignee_id: 'staff-1', status: 'completed', due_date: '2026-11-01' });
    task('archived', { assignee_id: 'staff-1', status: 'archived' });
    task('template', { assignee_id: 'staff-1', is_template: true });
    kvStore.set('task:debris', 'not a task');
    return task;
  };
  const titles = (result: unknown) =>
    (result as { tasks: Array<{ title: string }> }).tasks.map((task) => task.title);

  it('defaults to the asker’s open tasks, soonest first, undated last', async () => {
    seed();
    const result = (await tasksTool(STAFF, NOW).run({})) as {
      today: string;
      whose: string;
      matched: number;
      tasks: Array<Record<string, unknown>>;
    };

    expect(result).toMatchObject({ today: '2026-12-05', whose: 'Shawn Francisco', matched: 3 });
    expect(titles(result)).toEqual(['Task overdue-mine', 'Task today-mine', 'Task undated-mine']);
    expect(result.tasks[0]).toMatchObject({ overdue: true, due: '2026-12-01', priority: 'high' });
    expect(result.tasks[1]).toMatchObject({ assignee: 'SF', due: '2026-12-05' });
    expect(result.tasks[1].overdue).toBeUndefined();
  });

  it('finds team follow-ups independently of original deadlines', async () => {
    const task = seed();
    const today = { follow_up_date: '2026-12-05' };
    task('review', { ...today, status: 'awaiting_approval', reviewer_id: STAFF.id });
    task('team', { ...today, status: 'waiting_client', collaborator_ids: [STAFF.id] });
    task('later', { status: 'blocked', assignee_id: STAFF.id, follow_up_date: '2026-12-06' });
    const tool = tasksTool(STAFF, NOW);
    expect(titles(await tool.run({ due: 'follow_up_due' }))).toEqual(['Task review', 'Task team']);
    expect(await tool.run({ status: 'blocked' })).toMatchObject({ matched: 1 });
  });

  it('widens to the whole team and narrows by status and due date', async () => {
    seed();
    const tool = tasksTool(STAFF, NOW);

    expect(titles(await tool.run({ assignee: 'anyone' }))).toHaveLength(4);
    expect(titles(await tool.run({ assignee: 'anyone', status: 'in_progress' }))).toEqual([
      'Task week-other',
    ]);
    expect(titles(await tool.run({ status: 'completed' }))).toEqual(['Task done-mine']);
    expect(titles(await tool.run({ due: 'overdue' }))).toEqual(['Task overdue-mine']);
    expect(titles(await tool.run({ due: 'today' }))).toEqual(['Task today-mine']);
    expect(titles(await tool.run({ assignee: 'anyone', due: 'next_7_days' }))).toEqual([
      'Task today-mine',
      'Task week-other',
    ]);
  });

  it('breaks a tie on the due date by priority', async () => {
    kvStore.set('task:a', {
      id: 'a',
      title: 'Low',
      status: 'new',
      priority: 'low',
      due_date: '2026-12-06',
      assignee_id: 'staff-1',
    });
    kvStore.set('task:b', {
      id: 'b',
      title: 'Critical',
      status: 'new',
      priority: 'critical',
      due_date: '2026-12-06',
      assignee_id: 'staff-1',
    });
    kvStore.set('task:c', {
      id: 'c',
      status: 'new',
      due_date: 'not a date',
      assignee_id: 'staff-1',
    });

    expect(titles(await tasksTool({ ...STAFF, name: '' }, NOW).run({}))).toEqual([
      'Critical',
      'Low',
      '(untitled)',
    ]);
  });
});

describe('list_calendar', () => {
  const reader = (
    events: Array<Record<string, unknown>>,
    reminders: Array<Record<string, unknown>> | Error = [],
  ) => {
    const calendar: CalendarReader = {
      getEvents: vi.fn(async () => events),
      getReminders: vi.fn(async () => {
        if (reminders instanceof Error) throw reminders;
        return reminders;
      }),
    };
    return calendar;
  };

  it('reads from the start of today in South Africa for a week by default', async () => {
    const calendar = reader([]);
    const result = (await calendarTool(STAFF, async () => calendar, NOW).run({})) as {
      from: string;
      to: string;
    };

    expect(result.from).toBe('2026-12-04T22:00:00.000Z');
    expect(result.to).toBe('2026-12-11T22:00:00.000Z');
    expect(calendar.getEvents).toHaveBeenCalledWith('staff-1', {
      start: new Date('2026-12-04T22:00:00.000Z'),
      end: new Date('2026-12-11T22:00:00.000Z'),
    });
  });

  it('starts today, not tomorrow, for someone asking late in the South African evening', async () => {
    const late = () => new Date('2026-12-05T21:30:00Z');
    const result = (await calendarTool(STAFF, async () => reader([]), late).run({ days: 1 })) as {
      from: string;
      to: string;
    };
    expect(result.from).toBe('2026-12-04T22:00:00.000Z');
    expect(result.to).toBe('2026-12-05T22:00:00.000Z');

    const afterMidnight = () => new Date('2026-12-05T22:30:00Z');
    const next = (await calendarTool(STAFF, async () => reader([]), afterMidnight).run({
      days: 1,
    })) as {
      from: string;
    };
    expect(next.from).toBe('2026-12-05T22:00:00.000Z');
  });

  it('caps the window and lists events in order without the cancelled ones', async () => {
    const calendar = reader([
      {
        title: 'Review',
        start_at: '2026-12-08T09:00:00Z',
        end_at: '2026-12-08T10:00:00Z',
        status: 'scheduled',
        event_type: 'meeting',
        location: 'Office',
      },
      { title: 'Cancelled', start_at: '2026-12-06T09:00:00Z', status: 'cancelled' },
      { title: 'Call', start_at: '2026-12-06T12:00:00Z', location_type: 'video' },
    ]);

    const result = (await calendarTool(STAFF, async () => calendar, NOW).run({ days: 500 })) as {
      to: string;
      events: Array<Record<string, unknown>>;
    };

    expect(result.to).toBe('2027-02-02T22:00:00.000Z');
    expect(result.events.map((event) => event.title)).toEqual(['Call', 'Review']);
    expect(result.events[0].where).toBe('video');
    expect(result.events[1]).toMatchObject({ where: 'Office', type: 'meeting' });
  });

  it('lists open reminders due in the window and flags the overdue ones', async () => {
    const calendar = reader(
      [],
      [
        { title: 'Call back', due_at: '2026-12-04T08:00:00Z', status: 'pending', priority: 'high' },
        { title: 'Later', due_at: '2027-06-01T08:00:00Z', status: 'pending' },
        { title: 'Done', due_at: '2026-12-05T08:00:00Z', status: 'completed' },
        { title: 'Dismissed', due_at: '2026-12-05T08:00:00Z', status: 'dismissed' },
        { title: 'Soon', due_at: '2026-12-07T08:00:00Z', status: 'pending' },
      ],
    );

    const { reminders } = (await calendarTool(STAFF, async () => calendar, NOW).run({
      days: 7,
    })) as {
      reminders: Array<Record<string, unknown>>;
    };

    expect(reminders).toEqual([
      { title: 'Call back', due: '2026-12-04T08:00:00Z', priority: 'high', overdue: true },
      { title: 'Soon', due: '2026-12-07T08:00:00Z', priority: undefined },
    ]);
  });

  it('still shows the meetings when reminders cannot be read', async () => {
    const calendar = reader(
      [{ title: 'Review', start_at: '2026-12-08T09:00:00Z' }],
      new Error('down'),
    );

    const result = (await calendarTool(STAFF, async () => calendar, NOW).run({ days: 0 })) as {
      events: unknown[];
      reminders: unknown;
    };

    expect(result.events).toHaveLength(1);
    // Not an empty list: Vasco would say there are no reminders.
    expect(result.reminders).toEqual({ error: 'Reminders could not be loaded just now.' });
  });
});

describe('get_practice_overview', () => {
  it('joins the dashboard with website leads nobody has called', async () => {
    const tool = practiceOverviewTool({
      dashboard: async () => ({ clients: { total: 4 } }),
      newLeads: async () => [
        {
          name: 'Thabo',
          topic: 'Retirement',
          createdAt: '2026-12-04',
          email: 'private@example.com',
        },
        { name: 'Anna', reason: 'Tax', createdAt: '2026-12-03' },
      ],
    });

    expect(await tool.run({})).toEqual({
      dashboard: { clients: { total: 4 } },
      websiteLeadsAwaitingContact: {
        count: 2,
        // Contact details stay in the Leads tab.
        latest: [
          { name: 'Thabo', topic: 'Retirement', received: '2026-12-04' },
          { name: 'Anna', topic: 'Tax', received: '2026-12-03' },
        ],
      },
    });
  });

  it('answers with whichever half it could load', async () => {
    const tool = practiceOverviewTool({
      dashboard: async () => {
        throw new Error('down');
      },
      newLeads: async () => {
        throw new Error('down');
      },
    });

    expect(await tool.run({})).toMatchObject({
      dashboard: { error: expect.any(String) },
      websiteLeadsAwaitingContact: { error: 'Website leads could not be loaded just now.' },
    });
  });
});

describe('get_platform_guide', () => {
  it('lists every admin module with its purpose and address', async () => {
    const { modules } = (await platformGuideTool().run({})) as {
      modules: Array<{ name: string; purpose: string; address: string }>;
    };

    expect(modules.length).toBeGreaterThan(10);
    expect(modules.find((module) => module.name === 'To-Do')!.address).toContain('?module=tasks');
  });
});
