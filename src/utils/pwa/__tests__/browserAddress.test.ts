import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ app: false }));
vi.mock('../../platform/nativeApp', () => ({ isNativeApp: () => native.app }));

const PAGE = '/resources/article/tax-year-end?nt=1#steps';
const ask = vi.fn();

/** The answer is kept for as long as the app is open, so each test opens it anew. */
async function browserAddress(...pages: string[]) {
  const opened = await import('../browserAddress');
  return Promise.all(pages.map((page) => opened.browserAddress(page)));
}

beforeEach(() => {
  vi.resetModules();
  native.app = false;
  ask.mockReset();
  vi.stubGlobal('fetch', ask);
});
afterEach(() => vi.unstubAllGlobals());

it('is the same page at the address without www, once that address has answered', async () => {
  ask.mockResolvedValue(new Response(null, { status: 200 }));
  expect(await browserAddress(PAGE, '/')).toEqual([
    'https://navigatewealth.co/resources/article/tax-year-end?nt=1&in=browser#steps',
    'https://navigatewealth.co/?in=browser',
  ]);
  expect(ask).toHaveBeenCalledOnce();
  // A redirect to www would hand the page back to the app.
  expect(ask.mock.calls[0][1]).toMatchObject({ redirect: 'error', credentials: 'omit' });
});

it.each([
  ['does not answer', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['has no page there', () => Promise.resolve(new Response(null, { status: 409 }))],
])('is not given while the address without www %s', async (_, answer) => {
  ask.mockImplementation(answer);
  expect(await browserAddress(PAGE)).toEqual([null]);
});

it('is the ordinary address in the store app, which owns no links', async () => {
  native.app = true;
  expect(await browserAddress(PAGE)).toEqual([`https://www.navigatewealth.co${PAGE}`]);
  expect(ask).not.toHaveBeenCalled();
});
