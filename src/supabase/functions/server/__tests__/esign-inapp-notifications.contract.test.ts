import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { EsignKeys } from '../esign-keys.ts';
import * as kv from '../kv_store.tsx';
import { enqueue, list, markAllRead, markRead } from '../esign-inapp-notifications.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const ME = 'user-1';
const tell = (title: string, userId = ME) =>
  enqueue({ userId, type: 'signer.signed', title, body: 'Signed' });
const titles = async () => (await list(ME)).items.map(({ title }) => title);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
});

describe('the bell of the e-signature module', () => {
  it('lists the newest first and counts what is unread', async () => {
    const first = await tell('First');
    await tell('Second');
    await tell('Of somebody else', 'user-2');
    expect(await titles()).toEqual(['Second', 'First']);
    expect(await list(ME)).toMatchObject({ unread: 2, total: 2 });

    expect(await markRead(ME, first!.id)).toBe(true);
    expect(await markRead(ME, first!.id)).toBe(true);
    expect(await list(ME)).toMatchObject({ unread: 1, total: 2 });
    expect((await list(ME, { unreadOnly: true })).items.map(({ title }) => title)).toEqual([
      'Second',
    ]);

    expect(await markAllRead(ME)).toBe(1);
    expect(await list(ME)).toMatchObject({ unread: 0, total: 2 });
  });

  it("does not mark somebody else's notification as read", async () => {
    const theirs = await tell('Of somebody else', 'user-2');
    expect(await markRead(ME, theirs!.id)).toBe(false);
    expect(await markRead(ME, 'no-such-id')).toBe(false);
    expect(await list('user-2')).toMatchObject({ unread: 1 });
  });

  it('keeps the newest hundred and removes the one that drops off', async () => {
    const oldest = await tell('Number 0');
    for (let number = 1; number <= 100; number += 1) await tell(`Number ${number}`);
    expect(await list(ME, { limit: 100 })).toMatchObject({ total: 100 });
    expect((await list(ME, { limit: 1 })).items).toMatchObject([{ title: 'Number 100' }]);
    expect(kvStore.has(EsignKeys.notification(oldest!.id))).toBe(false);
  });

  it('stores nothing for nobody', async () => {
    expect(await tell('To nobody', '')).toBeNull();
    expect(kvStore.size).toBe(0);
  });
});

describe('while the list cannot be read', () => {
  const unreadable = (...keys: string[]) => {
    const read = vi.mocked(kv.get).getMockImplementation()!;
    vi.mocked(kv.get).mockImplementation(async (key: string) => {
      if (keys.includes(key)) throw new Error('The data could not be read just now.');
      return read(key);
    });
    return () => vi.mocked(kv.get).mockImplementation(read);
  };

  it('leaves the list alone, instead of starting it anew with one entry', async () => {
    await tell('First');
    const readable = unreadable(EsignKeys.notificationsByUser(ME));
    expect(await tell('Second')).toBeNull();
    readable();
    expect(await titles()).toEqual(['First']);
    expect(await list(ME)).toMatchObject({ unread: 1, total: 1 });
  });

  it('says so, instead of showing an empty bell or marking nothing as read', async () => {
    const first = await tell('First');
    unreadable(EsignKeys.notificationsByUser(ME));
    await expect(list(ME)).rejects.toThrow('could not be read');
    await expect(markAllRead(ME)).rejects.toThrow('could not be read');
    expect(kvStore.get(EsignKeys.notificationsUnread(ME))).toBe(1);
    expect(kvStore.get(EsignKeys.notification(first!.id))).not.toHaveProperty('read_at');
  });
});
