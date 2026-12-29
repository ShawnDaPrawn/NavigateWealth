/** Which of the site's two addresses an emailed article link starts with. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const WWW = 'https://www.navigatewealth.co';
const WITHOUT_WWW = 'https://navigatewealth.co';
const PATH = '/resources/article/two-pot-reform';

const ask = vi.fn<typeof fetch>();
const page = (body: string, init?: ResponseInit) => async () => new Response(body, init);
const WEBSITE = '<!doctype html><title>Two pots | Navigate Wealth</title><div id="root"></div>';

/** A fresh server: what an earlier test was told is forgotten. */
const freshServer = async () => {
  vi.resetModules();
  return (await import('../article-link-origin.ts')).articleLinkOrigin;
};

beforeEach(() => {
  ask.mockReset();
  vi.stubGlobal('fetch', ask);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('articleLinkOrigin', () => {
  it('leaves www out once that address shows the article itself, so the app does not catch it', async () => {
    ask.mockImplementation(page(WEBSITE));
    const articleLinkOrigin = await freshServer();

    expect(await articleLinkOrigin(PATH)).toBe(WITHOUT_WWW);
    expect(ask.mock.calls[0][0]).toBe(`${WITHOUT_WWW}${PATH}`);
    // A redirect that is followed would look like the page itself.
    expect(ask.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it.each([
    ['nothing answers there', () => Promise.reject(new TypeError('handshake failure'))],
    ['the registrar says it has no such site', page('error code: 1001', { status: 409 })],
    [
      'it only sends people on to www',
      page('', { status: 301, headers: { location: `${WWW}${PATH}` } }),
    ],
    ['it shows a page of somebody else', page('<h1>navigatewealth.co is parked here</h1>')],
  ])('uses www when %s', async (_, answer) => {
    ask.mockImplementation(answer);
    expect(await (await freshServer())(PATH)).toBe(WWW);
  });

  it('does not keep an email waiting for an address that never answers', async () => {
    const limit = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    ask.mockImplementation(async (_, init) => {
      init?.signal?.throwIfAborted();
      return new Response(WEBSITE);
    });
    expect(await (await freshServer())(PATH)).toBe(WWW);
    expect(limit.mock.calls[0][0]).toBeLessThanOrEqual(5_000);
    limit.mockRestore();
  });

  it('asks once for a whole mailing, and again later', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T19:00:00Z') });
    ask.mockImplementation(async () => Promise.reject(new TypeError('handshake failure')));
    const articleLinkOrigin = await freshServer();
    const mailing = await Promise.all(Array.from({ length: 20 }, () => articleLinkOrigin(PATH)));
    expect(new Set(mailing)).toEqual(new Set([WWW]));
    expect(ask).toHaveBeenCalledTimes(1);

    // The owner has put the address right in the meantime.
    ask.mockImplementation(page(WEBSITE));
    vi.setSystemTime(new Date('2026-12-29T19:11:00Z'));
    expect(await articleLinkOrigin(PATH)).toBe(WITHOUT_WWW);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
