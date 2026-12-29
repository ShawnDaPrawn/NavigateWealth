/**
 * The routes that keep an eye on e-signatures: the alert about documents that
 * nobody opens, the audit search and the hourly self-check. The services run
 * for real on an in-memory store; sign-in and the outgoing email are stood in
 * for.
 */
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';
import { kvStore } from './helpers/contract-harness.ts';

const secrets = vi.hoisted(() => {
  const values: Record<string, string | undefined> = { CRON_SECRET: 'cron-secret' };
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key in values ? values[key] : `test-${key}`) },
  };
  return values;
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-postgres-repo.ts', () => ({ esignPgRepo: { insertAudit: vi.fn() } }));
const mail = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../email-service.ts', async (importActual) => ({
  ...(await importActual<typeof import('../email-service.ts')>()),
  sendEmail: mail.send,
}));
vi.mock('../auth-mw.ts', async () => {
  const actual = await vi.importActual<typeof import('../auth-mw.ts')>('../auth-mw.ts');
  return { ...actual, enforceAccountSecurity: vi.fn(async () => undefined) };
});
const people = vi.hoisted(
  () =>
    ({
      admin: { id: 'admin-1', app_metadata: { role: 'admin', firm_id: 'ours' } },
      client: { id: 'client-1', app_metadata: { role: 'client' } },
    }) as Record<string, { id: string; app_metadata: Record<string, string> }>,
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) =>
        people[token]
          ? { data: { user: { ...people[token], user_metadata: {} } }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } },
      admin: {
        getUserById: async (id: string) => ({
          data: {
            user:
              id === 'admin-1'
                ? { id, email: 'sender@example.com', user_metadata: { full_name: 'Sam Sender' } }
                : null,
          },
        }),
      },
    },
  }),
}));

const app = new Hono().route('/', (await import('../esign-diagnostics-routes.ts')).default);

async function call(
  method: string,
  path: string,
  { as = 'admin', cron }: { as?: string | null; cron?: string } = {},
) {
  const res = await app.request(path, {
    method,
    headers: {
      ...(as ? { Authorization: `Bearer ${as}` } : {}),
      ...(cron ? { 'x-cron-secret': cron } : {}),
    },
  });
  return { status: res.status, body: await res.json() };
}

const DAY = 24 * 60 * 60 * 1000;
const START = new Date('2026-12-14T08:00:00Z').getTime();
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

function document(id: string, over: Record<string, unknown> = {}, signer = {}) {
  kvStore.set(`esign:envelope:${id}`, {
    id,
    firm_id: 'ours',
    title: `Document ${id}`,
    status: 'sent',
    sent_at: daysAgo(8),
    created_by_user_id: 'admin-1',
    ...over,
  });
  kvStore.set(`esign:envelope:${id}:signers`, [`${id}-s1`]);
  kvStore.set(`esign:signer:${id}-s1`, { id: `${id}-s1`, email: 'signer@example.com', ...signer });
}
const sweep = async () => (await call('POST', '/maintenance/stuck-alert-sweep')).body;
const bell = () => (kvStore.get('esign:inapp:user:admin-1:notifs') as string[] | undefined) ?? [];
const audited = () =>
  [...kvStore.values()]
    .map((row) => (row as { action?: string } | null)?.action)
    .filter((action) => action === 'stuck_alert_emitted').length;

beforeEach(() => {
  kvStore.clear();
  mail.send.mockReset().mockResolvedValue(true);
  secrets.CRON_SECRET = 'cron-secret';
  vi.stubGlobal('crypto', webcrypto);
  vi.useFakeTimers({ now: START, toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('who may use them', () => {
  it.each([
    ['POST', '/maintenance/stuck-alert-sweep'],
    ['GET', '/audit/search'],
    ['GET', '/diagnostics/synthetic'],
    ['POST', '/diagnostics/synthetic/run'],
  ])('%s %s is for signed-in staff', async (method, path) => {
    expect((await call(method, path, { as: null })).status).toBe(401);
    expect((await call(method, path, { as: 'client' })).status).toBe(403);
    expect((await call(method, path)).status).toBe(200);
  });

  it.each(['/cron/stuck-alert-sweep', '/cron/synthetic-probe'])(
    'POST %s is for the scheduler, and for nobody when no secret is set',
    async (path) => {
      expect((await call('POST', path)).status).toBe(401);
      expect((await call('POST', path, { cron: 'a guess' })).status).toBe(401);
      expect((await call('POST', path, { as: null, cron: 'cron-secret' })).status).toBe(200);

      secrets.CRON_SECRET = undefined;
      expect((await call('POST', path, { cron: 'undefined' })).status).toBe(401);
      expect((await call('POST', path, { cron: 'cron-secret' })).status).toBe(401);
    },
  );
});

describe('the alert about a document nobody opened', () => {
  it('reaches the sender by email and in the app, once a week', async () => {
    document('a');
    expect(await sweep()).toEqual({ scanned: 1, alerted: 1, skippedCooldown: 0, failed: 0 });
    expect(mail.send).toHaveBeenCalledOnce();
    expect(mail.send.mock.calls[0][0]).toMatchObject({
      to: 'sender@example.com',
      subject: 'Reminder: "Document a" has been sitting unopened',
    });
    await vi.waitFor(() => expect(bell()).toHaveLength(1));
    expect(kvStore.get(`esign:inapp:notif:${bell()[0]}`)).toMatchObject({
      type: 'envelope.stuck',
      body: '"Document a" has been sitting for 8 days without being opened.',
    });
    expect(audited()).toBe(1);

    vi.setSystemTime(START + 6 * DAY);
    expect(await sweep()).toMatchObject({ alerted: 0, skippedCooldown: 1 });
    vi.setSystemTime(START + 7 * DAY);
    expect(await sweep()).toMatchObject({ alerted: 1 });
    expect(mail.send).toHaveBeenCalledTimes(2);
  });

  it('leaves alone what was opened, is younger than a week, or is no longer out', async () => {
    document('opened', {}, { viewed_at: daysAgo(3) });
    document('young', { sent_at: daysAgo(6) });
    document('draft', { status: 'draft', sent_at: undefined });
    document('done', { status: 'completed' });
    document('deleted', { deleted_at: daysAgo(1) });
    expect(await sweep()).toMatchObject({ alerted: 0, failed: 0 });
    expect(mail.send).not.toHaveBeenCalled();
    expect(audited()).toBe(0);
  });

  it('counts the people who should sign, not those who only get a copy', async () => {
    document('a');
    kvStore.set('esign:envelope:a:signers', ['a-s1', 'a-s2']);
    kvStore.set('esign:signer:a-s2', { id: 'a-s2', email: 'copy@example.com', kind: 'cc' });
    expect(await sweep()).toMatchObject({ alerted: 1 });
    expect(mail.send.mock.calls[0][0].text).toContain('the signer has not opened it yet');
  });

  it.each(['off', 'digest', 'completion_only'])(
    'sends no email to someone who chose "%s", but still shows it in the app',
    async (mode) => {
      kvStore.set('esign:notify:prefs:admin-1', { userId: 'admin-1', mode });
      document('a');
      expect(await sweep()).toMatchObject({ alerted: 1 });
      expect(mail.send).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(bell()).toHaveLength(1));
    },
  );

  it.each([
    ['is refused', async () => false],
    [
      'cannot be handed over',
      async () => {
        throw new Error('provider down');
      },
    ],
  ])('still shows in the app when the email %s, and sends only that again', async (_, refuse) => {
    kvStore.set('esign:webhook:subs_by_firm:ours', ['sub']);
    const subscription = { id: 'sub', firm_id: 'ours', active: true, events: ['envelope.stuck'] };
    kvStore.set('esign:webhook:sub:sub', subscription);
    const told = () => [
      bell().length,
      ((kvStore.get('esign:webhook:outbox:pending') as string[]) ?? []).length,
      audited(),
    ];
    document('a');
    document('b', { created_by_user_id: 'someone-who-left' });
    mail.send.mockImplementation(refuse);
    expect(await sweep()).toMatchObject({ scanned: 2, alerted: 1, failed: 1 });
    // One in the app for "a", and a webhook and an audit entry for each.
    await vi.waitFor(() => expect(told()).toEqual([1, 2, 2]));

    expect(await sweep()).toMatchObject({ alerted: 0, skippedCooldown: 1, failed: 1 });
    mail.send.mockReset().mockResolvedValue(true);
    vi.setSystemTime(START + DAY);
    expect(await sweep()).toMatchObject({ scanned: 2, alerted: 1, skippedCooldown: 1, failed: 0 });
    expect(mail.send).toHaveBeenCalledOnce();
    expect(told()).toEqual([1, 2, 2]);

    // The week counts from the first alert, not from the late email.
    vi.setSystemTime(START + 7 * DAY);
    expect(await sweep()).toMatchObject({ alerted: 2, skippedCooldown: 0 });
  });
});

describe('the audit search', () => {
  const event = (id: string, envelope: string, over: Record<string, unknown> = {}) =>
    kvStore.set(`esign:audit:${id}`, {
      id,
      envelope_id: envelope,
      actor_type: 'signer',
      action: 'signed',
      at: '2026-12-10T10:00:00.000Z',
      email: 'signer@example.com',
      metadata: {},
      ...over,
    });
  const search = async (query = '') => (await call('GET', `/audit/search${query}`)).body;
  const ids = async (query = '') =>
    (await search(query)).hits.map((hit: { id: string }) => hit.id) as string[];

  beforeEach(() => {
    document('a');
    document('b', { title: 'Second document' });
    document('theirs', { firm_id: 'theirs' });
    event('1', 'a');
    event('2', 'b', { at: '2026-12-12T10:00:00.000Z', action: 'viewed' });
    event('3', 'a', { at: '2026-12-13T10:00:00.000Z', email: 'other@example.com' });
    event('4', 'theirs', { at: '2026-12-13T11:00:00.000Z' });
    event('5', 'gone');
  });

  it('finds the events of the firm’s own documents, newest first, with the title', async () => {
    const result = await search();
    expect(result.hits.map((hit: { id: string }) => hit.id)).toEqual(['3', '2', '1']);
    expect(result.hits[1].envelope_title).toBe('Second document');
    expect(result.truncated).toBe(false);
  });

  it.each([
    ['?signer_email=SIGNER@example.com', ['2', '1']],
    ['?action=SIGN', ['3', '1']],
    ['?envelope_id=a', ['3', '1']],
    ['?from=2026-12-12T00:00:00.000Z', ['3', '2']],
    ['?to=2026-12-12T23:59:59.999Z', ['2', '1']],
    ['?envelope_id=theirs', []],
  ])('narrows the result with %s', async (query, expected) => {
    expect(await ids(query)).toEqual(expected);
  });

  it('says so when there is more than it shows', async () => {
    const result = await search('?limit=2');
    expect(result.hits).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });
});

describe('the self-check', () => {
  it('passes when storage, hashing, signing and PDFs work, and keeps a day of results', async () => {
    expect((await call('GET', '/diagnostics/synthetic')).body).toEqual({
      latest: null,
      history: [],
    });
    const { body } = await call('POST', '/diagnostics/synthetic/run');
    expect(body).toMatchObject({ ok: true });
    expect(Object.keys(body.checks).sort()).toEqual(['hmac', 'kv', 'pdfLib', 'sha256']);
    expect([...kvStore.keys()].filter((key) => key.startsWith('esign:synthetic:rt:'))).toEqual([]);

    kvStore.set(
      'esign:synthetic:history',
      Array.from({ length: 24 }, (_, i) => ({ ok: true, latencyMs: i, ranAt: 'earlier' })),
    );
    await call('POST', '/cron/synthetic-probe', { cron: 'cron-secret' });
    const seen = (await call('GET', '/diagnostics/synthetic')).body;
    expect(seen.latest.ok).toBe(true);
    expect(seen.history).toHaveLength(24);
    expect(seen.history[0].ranAt).toBe(new Date(START).toISOString());
  });

  it('fails, and says which part, when one of them does not work', async () => {
    vi.spyOn(webcrypto.subtle, 'digest').mockRejectedValueOnce(new Error('no hashing here'));
    const { body } = await call('POST', '/diagnostics/synthetic/run');
    expect(body.ok).toBe(false);
    expect(body.error).toBe('One or more subsystem checks failed');
    expect(body.checks.sha256).toMatchObject({ ok: false, detail: 'no hashing here' });
    expect(body.checks.kv.ok).toBe(true);
    expect((await call('GET', '/diagnostics/synthetic')).body.latest.ok).toBe(false);
  });
});
