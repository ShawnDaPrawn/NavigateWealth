// @vitest-environment jsdom
/**
 * A dropped connection is not an expired session.
 *
 * Runs the real Supabase client, so what is tested is what it really answers
 * when a refresh gets no reply. Only the network is faked.
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const HOUR = 3_600;
const holder = vi.hoisted(() => ({ client: null as unknown }));

vi.mock('../../supabase/info', () => ({ supabaseUrl: 'https://test.supabase.co' }));
vi.mock('../../supabase/client', () => ({ createClient: () => holder.client }));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const session = (token: string) => ({
  access_token: token,
  refresh_token: `${token}-refresh`,
  token_type: 'bearer',
  expires_in: HOUR,
  expires_at: Math.floor(Date.now() / 1000) + HOUR,
  user: { id: 'u1' },
});

/** What each side of the network does; a test changes them as it goes. */
let onRefresh: () => Response;
let onApi: (authorization: string | undefined) => Response;
const lost = (): Response => {
  throw new TypeError('Failed to fetch');
};

let api: typeof import('../client').api;
let stored: Map<string, string>;
const expired = vi.fn();
const EVENT = 'navigate-wealth:session-expired';

const get = async () => {
  const answer = api.get('/profile').catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return answer;
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expired.mockReset();
  window.addEventListener(EVENT, expired);
  onRefresh = () => json(200, session('second'));
  onApi = (authorization) =>
    authorization ? json(200, { sentWith: authorization }) : json(401, { error: 'Unauthorized' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: { headers: Record<string, string> }) =>
      String(url).includes('/auth/v1/token') ? onRefresh() : onApi(init.headers.Authorization),
    ),
  );

  stored = new Map([['session', JSON.stringify(session('first'))]]);
  holder.client = createClient('https://test.supabase.co', 'anon', {
    auth: {
      storageKey: 'session',
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => void stored.set(key, value),
        removeItem: (key) => void stored.delete(key),
      },
    },
  });
  ({ api } = await import('../client'));
  expect(await get()).toEqual({ sentWith: 'Bearer first' });
});

afterEach(() => {
  window.removeEventListener(EVENT, expired);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('keeps the person signed in when the connection drops, and carries on once it is back', async () => {
  vi.advanceTimersByTime(2 * HOUR * 1000);
  const [refresh, answer] = [onRefresh, onApi];
  onRefresh = onApi = lost;

  expect(await get()).toMatchObject({ code: 'NETWORK_ERROR' });
  expect(expired).not.toHaveBeenCalled();

  [onRefresh, onApi] = [refresh, answer];
  vi.advanceTimersByTime(60_000);
  expect(await get()).toEqual({ sentWith: 'Bearer second' });
});

it('keeps the person signed in when only the sign-in service is down', async () => {
  vi.advanceTimersByTime(2 * HOUR * 1000);
  onRefresh = () => json(503, { message: 'unavailable' });

  expect(await get()).toMatchObject({ code: 'NETWORK_ERROR' });
  expect(expired).not.toHaveBeenCalled();
});

it('uses the last minute of a token that could not be renewed early', async () => {
  vi.advanceTimersByTime((HOUR - 45) * 1000);
  onRefresh = lost;
  // Real time passes slowly here: the token still has to be valid afterwards.
  const answer = api.get('/profile');
  await vi.advanceTimersByTimeAsync(30_000);

  expect(await answer).toEqual({ sentWith: 'Bearer first' });
  expect(expired).not.toHaveBeenCalled();
});

it('still ends a session the sign-in service refuses to renew', async () => {
  vi.advanceTimersByTime(2 * HOUR * 1000);
  onRefresh = () => json(400, { code: 'refresh_token_not_found', message: 'Invalid' });

  expect(await get()).toMatchObject({ statusCode: 401 });
  expect(expired).toHaveBeenCalled();
});
