/**
 * The service worker's push handlers: what a push shows, and where a tap goes.
 *
 * The worker is plain JavaScript served from `public/`, so this loads the real
 * file into a stand-in `self` and fires events at it.
 *
 * Run: npx vitest run src/__tests__/service-worker.test.ts
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const SOURCE = readFileSync('public/service-worker.js', 'utf8');
const ORIGIN = 'https://www.navigatewealth.co';

type Handler = (event: Record<string, unknown>) => void;

function loadWorker(windows: Array<{ url: string }> = []) {
  const handlers: Record<string, Handler> = {};
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const opened: string[] = [];
  const navigated: string[] = [];
  const clientWindows = windows.map((w) => {
    const client = {
      url: w.url,
      focus: vi.fn(async () => client),
      navigate: vi.fn(async (url: string) => {
        navigated.push(url);
        return client;
      }),
    };
    return client;
  });
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    },
    skipWaiting: vi.fn(async () => undefined),
    registration: {
      showNotification: vi.fn(async (title: string, options: Record<string, unknown>) => {
        shown.push({ title, options });
      }),
    },
    clients: {
      claim: vi.fn(async () => undefined),
      matchAll: vi.fn(async () => clientWindows),
      openWindow: vi.fn(async (url: string) => {
        opened.push(url);
        return null;
      }),
    },
  };
  new Function('self', SOURCE)(self);

  async function fire(type: string, event: Record<string, unknown>) {
    let pending: Promise<unknown> = Promise.resolve();
    handlers[type]({ ...event, waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;
  }

  return { fire, shown, opened, navigated, clientWindows };
}

const pushEvent = (payload: unknown) => ({
  data: { json: () => (typeof payload === 'string' ? JSON.parse(payload) : payload) },
});

describe('push', () => {
  it('shows the title and body Firebase delivered under data', async () => {
    const worker = loadWorker();
    await worker.fire(
      'push',
      pushEvent({
        data: { kind: 'test', title: 'Navigate Wealth', body: 'It works.', link: '/dashboard' },
        from: '123',
      }),
    );
    expect(worker.shown).toEqual([
      {
        title: 'Navigate Wealth',
        options: expect.objectContaining({
          body: 'It works.',
          tag: 'test',
          data: { link: '/dashboard' },
        }),
      },
    ]);
  });

  it('still shows something for an empty or unreadable push, as browsers require', async () => {
    const worker = loadWorker();
    await worker.fire('push', {
      data: {
        json: () => {
          throw new Error('not json');
        },
      },
    });
    await worker.fire('push', {});
    expect(worker.shown).toHaveLength(2);
    expect(worker.shown[0].title).toBe('Navigate Wealth');
    expect(worker.shown[0].options.data).toEqual({ link: '/dashboard' });
  });

  it.each(['https://evil.example/x', '//evil.example/x', 'javascript:alert(1)', '/\\evil'])(
    'keeps a tap on this site when the link is %s',
    async (link) => {
      const worker = loadWorker();
      await worker.fire('push', pushEvent({ data: { title: 't', body: 'b', link } }));
      expect(worker.shown[0].options.data).toEqual({ link: '/dashboard' });
    },
  );
});

describe('notificationclick', () => {
  const click = (link: unknown) => ({
    notification: { close: vi.fn(), data: { link } },
  });

  it('opens a new window when the portal is not open', async () => {
    const worker = loadWorker();
    await worker.fire('notificationclick', click('/communication'));
    expect(worker.opened).toEqual([`${ORIGIN}/communication`]);
  });

  it('focuses an open portal window and takes it to the link', async () => {
    const worker = loadWorker([{ url: `${ORIGIN}/dashboard` }]);
    await worker.fire('notificationclick', click('/communication'));
    expect(worker.clientWindows[0].focus).toHaveBeenCalled();
    expect(worker.navigated).toEqual([`${ORIGIN}/communication`]);
    expect(worker.opened).toEqual([]);
  });

  it('never opens another site', async () => {
    const worker = loadWorker();
    await worker.fire('notificationclick', click('https://evil.example/'));
    expect(worker.opened).toEqual([`${ORIGIN}/dashboard`]);
  });
});
