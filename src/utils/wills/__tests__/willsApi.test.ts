/**
 * The browser's calls to the will builder: what each sends, with whose
 * session, and what it makes of a refusal.
 *
 * Run: npx vitest run src/utils/wills/__tests__/willsApi.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getAccessToken = vi.fn<() => Promise<string | null>>();
vi.mock('../../api/client', () => ({ api: { getAccessToken: () => getAccessToken() } }));

import { simpleWill } from '../../../shared/wills/__tests__/fixtures';
import { emptyWorking } from '../../../shared/wills/questionnaire/working';
import { WILLS_BASE_URL } from '../verifyWill';
import { willsApi, WillsApiError } from '../willsApi';

const ID = '3f0c1e0a-6a51-4a53-9a55-0d6f3c1f6b11';

function answer(status: number, body: unknown) {
  const fetched = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

/** The one request that was made. */
function sent(fetched: ReturnType<typeof answer>) {
  expect(fetched).toHaveBeenCalledTimes(1);
  const [url, init] = fetched.mock.calls[0] as unknown as [string, RequestInit];
  return {
    path: url.replace(WILLS_BASE_URL, ''),
    method: init.method,
    headers: init.headers as Record<string, string>,
    body: init.body === undefined ? undefined : JSON.parse(init.body as string),
  };
}

beforeEach(() => {
  getAccessToken.mockResolvedValue('session-token');
});
afterEach(() => {
  vi.unstubAllGlobals();
  getAccessToken.mockReset();
});

describe('the status', () => {
  it('is asked for with no session', async () => {
    const fetched = answer(200, { enabled: false });
    expect(await willsApi.status()).toEqual({ enabled: false });
    expect(sent(fetched)).toEqual({ path: '/status', method: 'GET', headers: {}, body: undefined });
    expect(getAccessToken).not.toHaveBeenCalled();
  });
});

describe('a signed-in call', () => {
  it.each([
    ['savedAnswers', () => willsApi.savedAnswers(), 'GET', '/answers', undefined],
    ['list', () => willsApi.list(), 'GET', '/drafts', undefined],
    ['get', () => willsApi.get(ID), 'GET', `/drafts/${ID}`, undefined],
    ['issue', () => willsApi.issue(ID), 'POST', `/drafts/${ID}/issue`, {}],
    ['assess', () => willsApi.assess(simpleWill()), 'POST', '/assess', { answers: simpleWill() }],
    ['draft', () => willsApi.draft(simpleWill()), 'POST', '/drafts', { answers: simpleWill() }],
    [
      'saveAnswers',
      () => willsApi.saveAnswers(emptyWorking()),
      'POST',
      '/answers',
      { answers: emptyWorking() },
    ],
    ['saveAnswers(null)', () => willsApi.saveAnswers(null), 'POST', '/answers', { answers: null }],
    ['setting', () => willsApi.setting(), 'GET', '/setting', undefined],
    ['saveSetting', () => willsApi.saveSetting(true), 'POST', '/setting', { enabled: true }],
  ])('%s sends the session and the right request', async (_name, run, method, path, body) => {
    const fetched = answer(200, { ok: true });
    expect(await run()).toEqual({ ok: true });
    const request = sent(fetched);
    expect(request).toMatchObject({ path, method, body });
    expect(request.headers.Authorization).toBe('Bearer session-token');
    expect(request.headers['Content-Type']).toBe(
      body === undefined ? undefined : 'application/json',
    );
  });

  it('sends nothing when nobody is signed in', async () => {
    getAccessToken.mockResolvedValue(null);
    const fetched = answer(200, {});
    await expect(willsApi.list()).rejects.toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    expect(fetched).not.toHaveBeenCalled();
  });

  it('keeps a will id from changing the path', async () => {
    const fetched = answer(200, {});
    await willsApi.get('../setting?x=1');
    expect(sent(fetched).path).toBe('/drafts/..%2Fsetting%3Fx%3D1');
  });
});

describe('a refusal', () => {
  it('carries the server’s code, its words and whatever else it said', async () => {
    answer(409, {
      error: 'A will is already being drafted',
      code: 'WILL_DRAFT_IN_PROGRESS',
      willId: ID,
    });
    const refused = await willsApi.draft(simpleWill()).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(WillsApiError);
    expect(refused).toMatchObject({
      message: 'A will is already being drafted',
      status: 409,
      code: 'WILL_DRAFT_IN_PROGRESS',
      details: { willId: ID },
    });
  });

  it('says the builder is switched off by its code', async () => {
    answer(403, { error: 'The will builder is not available yet', code: 'WILL_BUILDER_OFF' });
    await expect(willsApi.savedAnswers()).rejects.toMatchObject({
      status: 403,
      code: 'WILL_BUILDER_OFF',
    });
  });

  it('still has a code when the answer is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502 })),
    );
    await expect(willsApi.list()).rejects.toMatchObject({
      message: 'Request failed (502)',
      status: 502,
      code: 'REQUEST_FAILED',
      details: {},
    });
  });

  it('says so in plain words when the function cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(willsApi.status()).rejects.toMatchObject({
      message: 'The will builder could not be reached. Check your connection and try again.',
      status: 0,
      code: 'NETWORK',
    });
  });
});

describe('a will’s pages', () => {
  it.each([
    ['previewPdf', () => willsApi.previewPdf(ID), `/drafts/${ID}/preview.pdf`],
    ['documentPdf', () => willsApi.documentPdf(ID), `/drafts/${ID}/document.pdf`],
  ])('%s fetches the file with the session', async (_name, run, path) => {
    const fetched = vi.fn(
      async () =>
        new Response('%PDF-1.7', { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
    );
    vi.stubGlobal('fetch', fetched);
    const file = await run();
    expect(await file.text()).toBe('%PDF-1.7');
    const request = sent(fetched as unknown as ReturnType<typeof answer>);
    expect(request).toMatchObject({ path, method: 'GET' });
    expect(request.headers).toEqual({ Authorization: 'Bearer session-token' });
  });

  it('refuses with the server’s code when the file is not to be had', async () => {
    answer(409, { error: 'This will has been issued', code: 'WILL_ISSUED' });
    await expect(willsApi.previewPdf(ID)).rejects.toMatchObject({
      status: 409,
      code: 'WILL_ISSUED',
    });
  });
});

describe('the save sent as the page is left', () => {
  /** A session token that expires `inSeconds` from now. */
  const jwt = (inSeconds: number, who = 'someone') => {
    const part = (value: object) =>
      btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const exp = Math.floor(Date.now() / 1000) + inSeconds;
    return `${part({ alg: 'HS256' })}.${part({ sub: who, exp })}.signature`;
  };
  const init = (fetched: ReturnType<typeof answer>) =>
    fetched.mock.calls.at(-1)?.[1 as never] as unknown as RequestInit;

  it('starts at once, with the session it already has, in a request that outlives the page', async () => {
    const token = jwt(3600, 'at-once');
    getAccessToken.mockResolvedValue(token);
    answer(200, { answers: null, updatedAt: null });
    await willsApi.savedAnswers();

    const fetched = answer(200, { updatedAt: 'now' });
    getAccessToken.mockClear();
    const saving = willsApi.saveAnswers(emptyWorking(), { keepalive: true });
    // Sent inside the caller's turn: an unloading page gives it no other.
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(init(fetched).keepalive).toBe(true);
    expect((init(fetched).headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`);
    expect(await saving).toEqual({ updatedAt: 'now' });
  });

  it('asks the session again rather than send a token about to expire', async () => {
    getAccessToken.mockResolvedValue(jwt(10, 'stale'));
    answer(200, { answers: null, updatedAt: null });
    await willsApi.savedAnswers();

    const fresh = jwt(3600, 'fresh');
    getAccessToken.mockResolvedValue(fresh);
    const fetched = answer(200, { updatedAt: 'now' });
    await willsApi.saveAnswers(emptyWorking(), { keepalive: true });
    expect(getAccessToken).toHaveBeenCalled();
    expect(init(fetched).keepalive).toBe(true);
    expect((init(fetched).headers as Record<string, string>).Authorization).toBe(`Bearer ${fresh}`);
  });

  it('is an ordinary request when the answers are too large to outlive the page', async () => {
    const fetched = answer(200, { updatedAt: 'now' });
    const working = emptyWorking();
    working.testator.fullName = 'x'.repeat(70_000);
    await willsApi.saveAnswers(working, { keepalive: true });
    expect(init(fetched).keepalive).toBe(false);
  });

  it('is not asked for by an ordinary save', async () => {
    const fetched = answer(200, { updatedAt: 'now' });
    await willsApi.saveAnswers(emptyWorking());
    expect(init(fetched).keepalive).toBeFalsy();
  });
});
