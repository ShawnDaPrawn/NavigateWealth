import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { taskReader } from './helpers/task-reader.ts';
import { kvStore } from './helpers/contract-harness.ts';

const { read, send, allowed } = vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  return { read: vi.fn(), send: vi.fn(), allowed: vi.fn() };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../cron-auth.ts', () => ({ isAuthorizedCronRequest: allowed }));
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
vi.mock('../email-service.ts', () => ({
  sendEmail: send,
  createEmailTemplate: (html: string) => html,
  getFooterSettings: async () => ({}),
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', async () => {
  const { createClient } =
    await vi.importActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js');
  return {
    createClient: () =>
      createClient('https://tasks.invalid', 'test', {
        global: { fetch: read },
        auth: { persistSession: false, autoRefreshToken: false },
      }),
  };
});
import app from '../tasks-digest-routes.ts';
import * as kv from '../kv_store.tsx';

const post = (query = '') => app.request('/send-overdue' + query, { method: 'POST' });
const status = async () => (await app.request('/status')).json();
const today = '2026-12-14';
const receipt = 'tasks_digest:last_sent';
const task = (id: string, changes: Record<string, unknown> = {}) => ({
  id,
  title: 'Task ' + id,
  dueDate: '2026-12-12',
  ...changes,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-14T04:00:00Z'));
  allowed.mockReset().mockResolvedValue(true);
  send.mockReset().mockResolvedValue(true);
  read.mockReset().mockImplementation(taskReader(kvStore).request);
  kvStore.clear();
  kvStore.set('task:a', task('a'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('overdue task digest delivery', () => {
  it('allows only one provider call when two requests race', async () => {
    const replies = await Promise.all([post(), post()]);
    expect(send).toHaveBeenCalledTimes(1);
    const results = await Promise.all(replies.map((r) => r.json()));
    expect(results.filter((r) => r.sent)).toHaveLength(1);
    expect(await status()).toMatchObject({
      alreadySentToday: true,
      lastOverdueCount: 1,
      todayKey: today,
    });
    expect(await (await post()).json()).toMatchObject({ reason: 'already_sent_today' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not allow a forced run while the first send is waiting for the provider', async () => {
    const ready = Promise.withResolvers<void>();
    const accepted = Promise.withResolvers<boolean>();
    send.mockImplementationOnce(() => {
      ready.resolve();
      return accepted.promise;
    });
    const run = post();
    await ready.promise;
    try {
      expect((await post('?force=true')).status).toBe(409);
      expect(await status()).toMatchObject({
        deliveryUnconfirmed: true,
        pendingAttemptId: expect.any(String),
      });
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      accepted.resolve(true);
      await run;
    }
  });

  it('does not overwrite a newer receipt when a response crosses midnight', async () => {
    const ready = Promise.withResolvers<void>();
    const accepted = Promise.withResolvers<boolean>();
    send.mockImplementationOnce(() => {
      ready.resolve();
      return accepted.promise;
    });
    const prior = post();
    await ready.promise;
    vi.setSystemTime(new Date('2026-12-14T22:00:00Z'));
    const next = await post();
    accepted.resolve(true);
    await prior;
    expect(next.status).toBe(200);
    expect(await status()).toMatchObject({
      alreadySentToday: true,
      deliveryUnconfirmed: false,
      lastSentDate: '2026-12-15',
    });
    expect((await (await post()).json()).reason).toBe('already_sent_today');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('can finish recording today when an older receipt arrives during delivery', async () => {
    send.mockImplementationOnce(async () => {
      kvStore.set(receipt, { date: '2026-12-13', overdueCount: 2 });
      return true;
    });
    expect((await post()).status).toBe(200);
    expect(await status()).toMatchObject({ lastSentDate: today, deliveryUnconfirmed: false });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not overwrite a conflicting same-day receipt or resend', async () => {
    const other = { date: today, overdueCount: 2, attemptId: 'other' };
    send.mockImplementationOnce(async () => {
      kvStore.set(receipt, other);
      return true;
    });
    expect((await post()).status).toBe(503);
    expect(kvStore.get(receipt)).toEqual(other);
    expect((await post('?force=true')).status).toBe(409);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('rejects an upper key outside the task namespace', async () => {
    read.mockResolvedValueOnce(
      Response.json([{ key: 'other:row' }], { headers: { 'Content-Range': '0-0/1' } }),
    );
    expect((await post()).status).toBe(500);
    expect(send).not.toHaveBeenCalled();
    expect(kvStore.has('tasks_digest:attempt')).toBe(false);
  });

  it('stops before claiming when the calendar changes during selection', async () => {
    read.mockImplementation(
      taskReader(kvStore, { beforePage: () => vi.setSystemTime(new Date('2026-12-14T22:00:00Z')) })
        .request,
    );
    expect(await (await post()).json()).toMatchObject({ reason: 'day_changed' });
    expect(kvStore.has('tasks_digest:attempt')).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('holds delivery if acceptance could not be recorded, even on a forced retry', async () => {
    kvStore.set(receipt, { date: '2026-12-13', overdueCount: 3 });
    vi.mocked(kv.setIfFieldEquals).mockRejectedValueOnce(new Error('write interrupted'));
    const first = await post();
    expect(send).toHaveBeenCalledTimes(1);
    expect(first.status).toBe(503);
    expect((await post()).status).toBe(409);
    expect((await post('?force=true')).status).toBe(409);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await status()).toMatchObject({ alreadySentToday: false, deliveryUnconfirmed: true });
  });
});

describe('digest membership and completeness', () => {
  it('denies an anonymous request before any task read, reservation or email', async () => {
    allowed.mockResolvedValue(false);
    expect((await post()).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    expect(kv.setIfAbsent).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('honours existing receipts and allows one explicit repeat from a confirmed state', async () => {
    kvStore.set(receipt, { date: today, overdueCount: 4 });
    expect(await status()).toMatchObject({ alreadySentToday: true, lastOverdueCount: 4 });
    expect(await (await post()).json()).toMatchObject({ reason: 'already_sent_today' });
    expect(read).not.toHaveBeenCalled();
    expect(await (await post('?force=true')).json()).toMatchObject({ sent: true });
    expect(send).toHaveBeenCalledTimes(1);
    await Promise.all([post('?force=1'), post('?force=true')]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].batchId).not.toEqual(send.mock.calls[1][0].batchId);
    expect(await status()).toMatchObject({ deliveryUnconfirmed: false, lastOverdueCount: 1 });
  });

  it.each(['rejection', 'timeout'])(
    'holds a provider %s until reconciled, then allows the next day',
    async (outcome) => {
      if (outcome === 'timeout') send.mockRejectedValueOnce(new Error('timeout'));
      else send.mockResolvedValueOnce(false);
      expect((await post()).status).toBe(503);
      expect((await post()).status).toBe(409);
      expect(kvStore.has(receipt)).toBe(false);
      expect(send).toHaveBeenCalledTimes(1);
      vi.setSystemTime(new Date('2026-12-14T22:00:00Z'));
      expect(await (await post()).json()).toMatchObject({ sent: true });
      expect(await status()).toMatchObject({
        todayKey: '2026-12-15',
        lastSentDate: '2026-12-15',
        deliveryUnconfirmed: false,
      });
      expect(send).toHaveBeenCalledTimes(2);
    },
  );

  it('uses Johannesburg midnight and the two due-date spellings, safely rendering the sorted rows', async () => {
    vi.setSystemTime(new Date('2026-12-13T22:00:00Z'));
    kvStore.set(
      'task:b',
      task('b', {
        title: 'Priority <A&B>',
        category: '<Operations>',
        due_date: '2026-12-13T21:59:59Z',
        priority: 'critical',
        assignee_id: 'staff',
      }),
    );
    kvStore.set('task:c', task('c', { due_date: '2026-12-13T22:00:00Z' }));
    kvStore.set('task:d', task('d', { status: 'archived' }));
    kvStore.set('task:e', task('e', { status: 'completed' }));
    kvStore.set('task:f', task('f', { due_date: 'invalid' }));
    kvStore.set('task:g', task('g', { title: '' }));
    kvStore.set(
      'task:h',
      task('h', { dueDate: '2026-12-10', status: 'waiting_provider', assigneeId: 'legacy' }),
    );
    kvStore.set('task:i', null);
    kvStore.set('other:task', task('j'));
    expect(await (await post()).json()).toMatchObject({
      sent: true,
      overdue_count: 3,
      breakdown: { critical: 1, high: 0, medium: 2, low: 0 },
    });
    const { html, text, kind, batchId } = send.mock.calls[0][0];
    expect(kind).toBe('tasks_digest');
    expect(batchId).toBe(
      'tasks_digest:' + (kvStore.get(receipt) as { attemptId: string }).attemptId,
    );
    expect(text).toMatch(/Priority <A&B>.*\(1d overdue\)[\s\S]*Task h[\s\S]*Task a/);
    expect(html).toContain('Priority &lt;A&amp;B&gt;');
    expect(html).toContain('&lt;Operations&gt;');
    expect(html).not.toContain('<Operations>');
  });

  it('distinguishes an empty board from one with no overdue rows', async () => {
    kvStore.clear();
    expect(await (await post()).json()).toMatchObject({ reason: 'no_tasks' });
    kvStore.set('task:c', task('c', { due_date: today }));
    expect(await (await post()).json()).toMatchObject({ reason: 'no_overdue_tasks' });
    expect(send).not.toHaveBeenCalled();
    expect(kvStore.has('tasks_digest:attempt')).toBe(false);
  });

  it('reads beyond a row cap without including an insert after the upper bound', async () => {
    kvStore.clear();
    for (let i = 0; i < 1001; i++) {
      const id = String(i).padStart(4, '0');
      kvStore.set('task:' + id, task(id, { status: i === 1000 ? 'blocked' : 'completed' }));
    }
    const source = taskReader(kvStore, {
      cap: 79,
      beforePage: (i) => {
        if (i === 1) kvStore.set('task:zz', task('zz'));
      },
    });
    read.mockImplementation(source.request);
    expect(await (await post()).json()).toMatchObject({ sent: true, overdue_count: 1 });
    expect(source.pages).toHaveLength(13);
    expect(new Set(source.pages.flat()).size).toBe(1001);
    expect(send.mock.calls[0][0].text).toContain('Task 1000');
    expect(send.mock.calls[0][0].text).not.toContain('Task zz');
  });

  it.each(['insert', 'delete', 'repeat', 'interrupted', 'missing count'])(
    'does not dispatch a partial digest after %s',
    async (mode) => {
      kvStore.set('task:c', task('c'));
      const source = taskReader(kvStore, {
        cap: 1,
        repeatCursor: mode === 'repeat',
        failPage: mode === 'interrupted' ? 1 : undefined,
        omitCount: mode === 'missing count',
        beforePage: (n) => {
          if (n !== 1) return;
          if (mode === 'insert') kvStore.set('task:b', task('b'));
          if (mode === 'delete') kvStore.delete('task:c');
        },
      });
      read.mockImplementation(source.request);
      expect((await post()).status).toBe(500);
      expect(kvStore.has('tasks_digest:attempt')).toBe(false);
      expect(send).not.toHaveBeenCalled();
      read.mockImplementation(taskReader(kvStore).request);
      expect(await (await post()).json()).toMatchObject({ sent: true });
      expect(send).toHaveBeenCalledTimes(1);
    },
  );
});
