/**
 * `getStats` — the payload behind `/admin/stats`.
 *
 * This is the route the admin dashboard blocks its first paint on, and it
 * reads three unrelated things: the applications, the tasks and the clients.
 *
 * Two things are worth pinning. The reads must actually overlap: a future edit
 * that puts an `await` between them would keep every count correct and quietly
 * restore the latency. And a figure that could not be read must not look like a
 * figure: it is null, never a 0 and never a count made some other way.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/applications-service-stats.test.ts
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test-value' } });
});

/** Prefix → rows, plus the ability to make one prefix fail. */
const namespaces = new Map<string, unknown[]>();
const failingPrefixes = new Set<string>();
/** Resolved in call order, so a sequential implementation is visible. */
let prefixCallOrder: string[] = [];
/** Held-open reads, so a test can prove the next read started before this one finished. */
const gates = new Map<string, () => void>();

const getByPrefix = vi.fn(async (prefix: string) => {
  prefixCallOrder.push(prefix);
  const gate = gates.get(prefix);
  if (gate) {
    await new Promise<void>((resolve) => {
      gates.set(prefix, resolve);
      gate();
    });
  }
  if (failingPrefixes.has(prefix)) throw new Error(`${prefix} unavailable`);
  return namespaces.get(prefix) ?? [];
});

vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async () => null),
  set: vi.fn(async () => {}),
  del: vi.fn(async () => {}),
  mget: vi.fn(async (keys: string[]) => keys.map(() => undefined)),
  getByPrefix: (prefix: string) => getByPrefix(prefix),
}));

vi.mock('../stderr-logger.ts', () => ({
  createModuleLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    debug: vi.fn(),
  }),
}));

let eligibleClients: unknown[] = [];
let clientsServiceFails = false;
vi.mock('../client-management-service.ts', () => ({
  ClientsService: class {
    getAllClients() {
      if (clientsServiceFails) return Promise.reject(new Error('auth listing down'));
      return Promise.resolve(eligibleClients);
    }
  },
}));

vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({}),
}));

const { getStats } = await import('../applications-service-queries.ts');

const APPLICATION_PREFIX = 'application:';
const TASK_PREFIX = 'task:';

/** A root application document, which is what the stats filters keep. */
function application(id: string, status: string, createdAt = new Date().toISOString()) {
  return {
    id,
    user_id: `00000000-0000-4000-8000-${id.padStart(12, '0')}`,
    application_data: {},
    status,
    created_at: createdAt,
  };
}

beforeEach(() => {
  namespaces.clear();
  failingPrefixes.clear();
  gates.clear();
  prefixCallOrder = [];
  eligibleClients = [];
  clientsServiceFails = false;
  vi.clearAllMocks();
});

describe('getStats — counts', () => {
  it('counts applications by status', async () => {
    namespaces.set(APPLICATION_PREFIX, [
      application('1', 'draft'),
      application('2', 'in_progress'),
      application('3', 'approved'),
      application('4', 'declined'),
      application('5', 'submitted'),
    ]);

    const stats = await getStats();

    expect(stats.total).toBe(5);
    expect(stats.draft).toBe(1);
    expect(stats.application_in_progress).toBe(1);
    expect(stats.incomplete).toBe(2);
    expect(stats.approved).toBe(1);
    expect(stats.declined).toBe(1);
    expect(stats.submitted_for_review).toBe(1);
  });

  it('counts the whole of last month, its final day included', async () => {
    const now = new Date();
    const at = (month: number, day: number, hour: number) =>
      new Date(now.getFullYear(), now.getMonth() + month, day, hour).toISOString();
    namespaces.set(APPLICATION_PREFIX, [
      application('1', 'submitted', at(0, 0, 15)), // last day of last month, 15:00
      application('2', 'submitted', at(-1, 1, 0)), // first moment of last month
      application('3', 'submitted', at(0, 1, 0)), // first moment of this month
      application('4', 'submitted', at(-1, 0, 23)), // the month before
    ]);

    const stats = await getStats();

    expect(stats.new_last_month).toBe(2);
    expect(stats.new_this_month).toBe(1);
  });

  it('counts pending and new tasks', async () => {
    namespaces.set(TASK_PREFIX, [
      { status: 'new' },
      { status: 'in_progress' },
      { status: 'completed' },
    ]);

    const stats = await getStats();

    expect(stats.new_tasks).toBe(1);
    expect(stats.pending_tasks).toBe(2);
  });

  it('takes the client count from Client Management, so the two cannot disagree', async () => {
    eligibleClients = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    namespaces.set(APPLICATION_PREFIX, [application('1', 'approved')]);

    const stats = await getStats();

    expect(stats.total_clients).toBe(3);
    expect(stats.active_users).toBe(3);
  });
});

describe('getStats — what it reads', () => {
  it('starts every read before the first one has resolved', async () => {
    // Hold the applications read open; if the others were awaiting it, they
    // would not have been issued by the time we look.
    const applicationsStarted = new Promise<void>((resolve) => {
      gates.set(APPLICATION_PREFIX, resolve);
    });
    const pending = getStats();
    await applicationsStarted;

    expect(prefixCallOrder).toContain(TASK_PREFIX);

    gates.get(APPLICATION_PREFIX)?.();
    await pending;
  });

  it('reads nothing that no screen shows', async () => {
    await getStats();
    // Every admin tab asks for these figures once a minute.
    expect([...prefixCallOrder].sort()).toEqual([APPLICATION_PREFIX, TASK_PREFIX]);
  });
});

describe('getStats — a read that fails', () => {
  it('leaves the task figures out, and the others stand', async () => {
    failingPrefixes.add(TASK_PREFIX);
    eligibleClients = [{ id: 'a' }];
    namespaces.set(APPLICATION_PREFIX, [application('1', 'approved')]);

    const stats = await getStats();

    expect(stats.new_tasks).toBeNull();
    expect(stats.pending_tasks).toBeNull();
    expect(stats.total).toBe(1);
    expect(stats.total_clients).toBe(1);
  });

  it('leaves the client figure out, rather than count the owners of applications', async () => {
    clientsServiceFails = true;
    namespaces.set(APPLICATION_PREFIX, [
      application('1', 'approved'),
      application('2', 'draft'),
      // A third application owned by the same user as the first.
      { ...application('3', 'draft'), user_id: application('1', 'approved').user_id },
    ]);

    const stats = await getStats();

    expect(stats.total_clients).toBeNull();
    expect(stats.active_users).toBeNull();
    expect(stats.total).toBe(3);
  });

  it('fails when the applications could not be read: most of the figures are theirs', async () => {
    failingPrefixes.add(APPLICATION_PREFIX);
    namespaces.set(TASK_PREFIX, [{ status: 'new' }]);
    eligibleClients = [{ id: 'a' }];

    await expect(getStats()).rejects.toThrow('application: unavailable');
  });
});
