/**
 * book-insights-service.ts — loading the book and answering questions about it.
 *
 * The KV store is the in-memory harness; the client list is stubbed because
 * it comes from Supabase Auth. Everything between (policies, schemas, adviser
 * names, snapshots, caching) runs for real.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const clients = vi.hoisted(() => ({ list: [] as Array<Record<string, unknown>>, calls: 0 }));
vi.mock('../client-management-service.ts', () => ({
  ClientsService: class {
    async getAllClients() {
      clients.calls += 1;
      return clients.list;
    }
  },
}));

import { kvStore } from './helpers/contract-harness.ts';
import {
  getBookInsights,
  getBookOpportunities,
  getClientOpportunities,
  listDailySnapshots,
  loadBookDirectory,
  loadBookFacts,
  loadSchemaFields,
  queryBook,
  recordDailySnapshot,
  resetBookInsightsCache,
  southAfricanDate,
} from '../book-insights-service.ts';

const RISK_SCHEMA = {
  fields: [
    { id: 'rp_1', keyId: 'risk_life_cover', name: 'Life cover' },
    { id: 'rp_2', keyId: 'risk_disability', name: 'Disability cover' },
  ],
};
const INVEST_SCHEMA = { fields: [{ id: 'i_1', keyId: 'invest_current_value', name: 'Value' }] };

function seedBook() {
  kvStore.set('config:schema:risk_planning', RISK_SCHEMA);
  kvStore.set('config:schema:investments_voluntary', INVEST_SCHEMA);
  kvStore.set('personnel:profile:adv-1', { id: 'adv-1', firstName: 'Thandi', lastName: 'Nkosi' });

  clients.list = [
    {
      id: 'c1',
      firstName: 'Lerato',
      lastName: 'Mokoena',
      email: 'lerato@example.co.za',
      applicationStatus: 'approved',
      profile: { gender: 'female', dateOfBirth: '1988-06-01', adviserId: 'adv-1' },
    },
    {
      id: 'c2',
      firstName: 'Pieter',
      lastName: 'Botha',
      email: 'pieter@example.co.za',
      applicationStatus: 'approved',
      profile: { gender: 'Male', dateOfBirth: '1975-02-11' },
    },
    {
      id: 'c3',
      firstName: 'Aisha',
      lastName: 'Khan',
      email: 'aisha@example.co.za',
      applicationStatus: 'submitted',
      profile: { personalInformation: { gender: 'Female' } },
    },
    { id: 'gone', firstName: 'Closed', lastName: 'Account', deleted: true, profile: {} },
  ];

  kvStore.set('policies:client:c1', [
    { id: 'p1', categoryId: 'risk_planning', data: { rp_1: 2_000_000, rp_2: 1_000_000 } },
    { id: 'p2', categoryId: 'investments_voluntary', data: { i_1: 400_000 } },
    { id: 'p3', categoryId: 'risk_planning', data: { rp_1: 9_000_000 }, archived: true },
  ]);
  // An older row that wrapped the list in an object.
  kvStore.set('policies:client:c2', {
    policies: [{ id: 'p4', categoryId: 'risk_planning', data: { rp_1: 1_000_000 } }],
  });
}

beforeEach(() => {
  kvStore.clear();
  clients.calls = 0;
  resetBookInsightsCache();
  seedBook();
});

describe('loading the book', () => {
  it('only counts drafts with evidence of progress, even when signup prefills personal details', async () => {
    const signup = { id: 'new', accountStatus: 'no_application', applicationStatus: 'draft' };
    const draft = {
      status: 'draft',
      currentStep: 1,
      stepsCompleted: [],
      application_data: { firstName: 'Mira' },
    };
    clients.list = [
      { ...signup, application: draft },
      { ...signup, id: 'saved', application: { ...draft, stepsCompleted: [1] } },
      { ...signup, id: 'older', application: { current_step: 2 } },
      { ...signup, id: 'submitted', applicationStatus: 'submitted' },
    ];
    expect((await loadBookFacts()).map((f) => [f.clientId, f.applicationStarted])).toEqual([
      ['new', false],
      ['saved', true],
      ['older', true],
      ['submitted', true],
    ]);
  });

  it('expires cached ages at midnight in Johannesburg even inside the five minute cache', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      clients.list = [
        { id: 'c1', applicationStatus: 'approved', profile: { dateOfBirth: '1962-01-01' } },
      ];
      vi.setSystemTime(new Date('2026-12-31T21:59:55Z'));
      expect((await loadBookFacts())[0].age).toBe(64);
      vi.setSystemTime(new Date('2026-12-31T22:00:01Z'));
      expect((await loadBookFacts())[0].age).toBe(65);
      expect(clients.calls).toBe(2);
    } finally {
      vi.useRealTimers();
      resetBookInsightsCache();
    }
  });

  it('reduces everyone still on the book to dimensions and measures', async () => {
    const facts = await loadBookFacts();

    expect(facts.map((fact) => fact.clientId)).toEqual(['c1', 'c2', 'c3']);
    expect(facts[0]).toMatchObject({
      policyCount: 2,
      dimensions: { gender: 'Female', relationship: 'Client', adviser: 'Thandi Nkosi' },
      measures: {
        lifeCover: 2_000_000,
        disabilityCover: 1_000_000,
        investmentAssets: 400_000,
        assetsUnderManagement: 400_000,
      },
    });
    expect(facts[1].measures.lifeCover).toBe(1_000_000);
    expect(facts[2]).toMatchObject({ policyCount: 0, dimensions: { relationship: 'Applicant' } });
  });

  it('serves repeat questions from one load, and reloads when asked to be fresh', async () => {
    await loadBookFacts();
    await queryBook();
    await loadBookDirectory();
    expect(clients.calls).toBe(1);

    await loadBookFacts({ fresh: true });
    expect(clients.calls).toBe(2);
  });

  it('keeps a directory of names for finding a person, with nothing financial in it', async () => {
    expect(await loadBookDirectory()).toEqual([
      { id: 'c1', name: 'Lerato Mokoena', email: 'lerato@example.co.za', relationship: 'Client' },
      { id: 'c2', name: 'Pieter Botha', email: 'pieter@example.co.za', relationship: 'Client' },
      { id: 'c3', name: 'Aisha Khan', email: 'aisha@example.co.za', relationship: 'Applicant' },
    ]);
  });

  it('falls back to the built-in schema for a category with none stored', async () => {
    kvStore.delete('config:schema:risk_planning');
    const fields = await loadSchemaFields(['risk_planning', 'risk_planning', '', 'made_up']);

    expect(fields.get('risk_planning')!.length).toBeGreaterThan(0);
    expect(fields.get('made_up')).toEqual([]);
    expect(await loadSchemaFields([])).toEqual(new Map());
  });
});

describe('answering a question about the book', () => {
  it('totals the whole book by default', async () => {
    const answer = await queryBook();

    expect(answer).toMatchObject({
      scope: 'all',
      groupedBy: null,
      groups: [],
      recordedFor: null,
      totals: { people: 3, withPolicies: 2, policies: 3, measures: { lifeCover: 3_000_000 } },
    });
    expect(answer.note).toContain('Assets under management');
  });

  it('narrows by scope and filter, then breaks the slice down', async () => {
    const answer = await queryBook({
      scope: 'clients',
      filters: { gender: 'female' },
      groupBy: 'ageBand',
    });

    expect(answer.totals).toMatchObject({ people: 1, measures: { lifeCover: 2_000_000 } });
    expect(answer.groups).toHaveLength(1);
    expect(answer.recordedFor).toBe(1);
  });
});

describe('the report behind Reporting › Book insights', () => {
  it('returns totals, every breakdown, completeness and labels in one read', async () => {
    const report = await getBookInsights('clients');

    expect(report.scope).toBe('clients');
    expect(report.totals.people).toBe(2);
    // Head counts describe the whole book whatever the scope.
    expect(report.counts).toEqual({ people: 3, clients: 2, applicants: 1 });
    expect(Object.keys(report.breakdowns)).toEqual([
      'ageBand',
      'gender',
      'maritalStatus',
      'province',
      'employmentStatus',
      'incomeBand',
      'relationship',
      'adviser',
    ]);
    expect(report.breakdowns.gender.map((group) => group.label)).toEqual(['Female', 'Male']);
    expect(report.completeness.gender).toBe(2);
    expect(report.labels.measures.lifeCover).toBe('Life cover');
  });

  it('records today’s figures so the book has a history', async () => {
    const report = await getBookInsights();

    expect(report.history).toHaveLength(1);
    expect(report.history[0]).toMatchObject({
      date: southAfricanDate(),
      people: 3,
      clients: 2,
      applicants: 1,
      measures: { lifeCover: 3_000_000 },
    });
  });

  it('still reports when the snapshot store is unreachable', async () => {
    const kv = await import('../kv_store.tsx');
    (kv.set as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('kv down'));

    const report = await getBookInsights();

    expect(report.totals.people).toBe(3);
    expect(report.history).toEqual([]);
  });

  it('degrades the adviser breakdown, not the totals, when staff cannot be read', async () => {
    const kv = await import('../kv_store.tsx');
    (kv.getByPrefix as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('kv down'),
    );

    const facts = await loadBookFacts({ fresh: true });

    expect(facts[0].dimensions.adviser).toBe('Unassigned');
    expect(facts[0].measures.lifeCover).toBe(2_000_000);
  });
});

describe('opportunities', () => {
  const byId = <T extends { id: string }>(list: T[], id: string) =>
    list.find((entry) => entry.id === id)!;

  it('names the people behind each screen', async () => {
    const { opportunities, note } = await getBookOpportunities();

    expect(byId(opportunities, 'no-retirement-savings')).toMatchObject({
      people: 2,
      clients: [
        expect.objectContaining({
          clientId: 'c1',
          name: 'Lerato Mokoena',
          adviser: 'Thandi Nkosi',
        }),
        expect.objectContaining({ clientId: 'c2', name: 'Pieter Botha', adviser: 'Unassigned' }),
      ],
    });
    expect(byId(opportunities, 'applicants-waiting').clients).toEqual([
      expect.objectContaining({ clientId: 'c3', name: 'Aisha Khan' }),
    ]);
    // Neither client has an employment status recorded, so nobody was checked.
    expect(byId(opportunities, 'no-income-protection')).toMatchObject({
      people: 0,
      notAssessed: 1,
    });
    expect(note).toContain('not needs analyses');
  });

  it('narrows to one adviser and caps a list when asked', async () => {
    const mine = await getBookOpportunities({ adviser: 'thandi nkosi', limit: 1 });

    expect(mine.adviser).toBe('thandi nkosi');
    expect(byId(mine.opportunities, 'no-retirement-savings')).toMatchObject({
      people: 1,
      clients: [expect.objectContaining({ clientId: 'c1' })],
    });
    expect(byId(mine.opportunities, 'applicants-waiting').people).toBe(0);

    const capped = await getBookOpportunities({ limit: 1 });
    const savings = byId(capped.opportunities, 'no-retirement-savings');
    expect(savings.people).toBe(2);
    expect(savings.clients).toHaveLength(1);
  });

  it('rides on the Book insights report, across the whole book whatever the scope', async () => {
    const report = await getBookInsights('clients');

    expect(byId(report.opportunities, 'applicants-waiting').people).toBe(1);
    expect(byId(report.opportunities, 'no-retirement-savings').clients[0].name).toBe(
      'Lerato Mokoena',
    );
  });

  it('says what one client’s record gives an adviser to raise', async () => {
    expect(await getClientOpportunities('c1')).toMatchObject({
      name: 'Lerato Mokoena',
      raise: [expect.objectContaining({ id: 'no-retirement-savings' })],
    });
    expect(await getClientOpportunities('gone')).toBeNull();
  });
});

describe('daily snapshots', () => {
  it('dates a reading by the South African day, which starts two hours before UTC’s', () => {
    expect(southAfricanDate(new Date('2026-12-05T21:59:00Z'))).toBe('2026-12-05');
    expect(southAfricanDate(new Date('2026-12-05T22:00:00Z'))).toBe('2026-12-06');
  });

  it('keeps one reading a day and leaves a fresh one alone', async () => {
    const facts = await loadBookFacts();
    const morning = new Date('2026-12-05T06:00:00Z');

    const first = await recordDailySnapshot(facts, morning);
    const minutesLater = await recordDailySnapshot([], new Date('2026-12-05T06:20:00Z'));
    expect(minutesLater).toEqual(first);

    const afternoon = await recordDailySnapshot([], new Date('2026-12-05T13:00:00Z'));
    expect(afternoon.people).toBe(0);
    expect(await listDailySnapshots()).toHaveLength(1);
  });

  it('lists readings oldest first and keeps only the most recent days asked for', async () => {
    for (const date of ['2026-12-03', '2026-12-01', '2026-12-02']) {
      kvStore.set(`book-insights:daily:${date}`, { date, recordedAt: `${date}T10:00:00Z` });
    }
    kvStore.set('book-insights:daily:junk', { nothing: true });

    expect((await listDailySnapshots()).map((row) => row.date)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    expect((await listDailySnapshots(2)).map((row) => row.date)).toEqual([
      '2026-12-02',
      '2026-12-03',
    ]);
  });
});
