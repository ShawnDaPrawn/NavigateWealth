/**
 * The browser's call to the public check of an issued will: what it sends,
 * and what it makes of each answer.
 *
 * Run: npx vitest run src/utils/wills/__tests__/verifyWill.test.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { verifyWill, WILL_CHECK_FAILED, WILLS_BASE_URL, WillVerifyError } from '../verifyWill';

const WILL = {
  code: 'NW-7K3M-Q9TD-X2HP',
  testator: 'Thandi Mokoena',
  issuedAt: '2026-12-12T08:00:00.000Z',
  pages: 3,
};

function answer(status: number, body: unknown) {
  const fetched = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetched);
  return fetched;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('verifyWill', () => {
  it('posts the code to the will builder with no session and nothing else', async () => {
    const fetched = answer(200, { verified: true, matchedBy: 'code', will: WILL });

    expect(await verifyWill({ code: WILL.code })).toEqual({
      verified: true,
      matchedBy: 'code',
      will: WILL,
    });

    expect(WILLS_BASE_URL).toMatch(/\/functions\/v1\/wills$/);
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${WILLS_BASE_URL}/verify`);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({ code: WILL.code });
  });

  it('posts a file as its fingerprint', async () => {
    const fetched = answer(200, { verified: false });

    expect(await verifyWill({ hash: 'ab'.repeat(32) })).toEqual({ verified: false });
    const [, init] = fetched.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ hash: 'ab'.repeat(32) });
  });

  it.each([
    [91, 'Too many checks from this connection. Please try again in 2 minutes.'],
    [45, 'Too many checks from this connection. Please try again in 1 minute.'],
    [undefined, 'Too many checks from this connection. Please try again in 1 minute.'],
  ])('says when to come back after the limit (%s seconds)', async (retryAfterSeconds, message) => {
    answer(429, { code: 'TOO_MANY_CHECKS', retryAfterSeconds });

    const error = await verifyWill({ code: WILL.code }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(WillVerifyError);
    expect((error as WillVerifyError).message).toBe(message);
    expect((error as WillVerifyError).code).toBe('TOO_MANY_CHECKS');
  });

  it.each([
    [
      'a refusal',
      400,
      { code: 'CODE_MALFORMED', error: 'That is not a verification code.' },
      'CODE_MALFORMED',
    ],
    ['a fault', 500, { error: 'Internal error' }, 'UNEXPECTED'],
    ['an answer that says neither yes nor no', 200, { ok: true }, 'UNEXPECTED'],
    ['a yes with no will', 200, { verified: true }, 'UNEXPECTED'],
  ])('does not pass off %s as an answer', async (_what, status, body, code) => {
    answer(status, body);

    const error = await verifyWill({ code: WILL.code }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(WillVerifyError);
    expect((error as WillVerifyError).message).toBe(WILL_CHECK_FAILED);
    expect((error as WillVerifyError).code).toBe(code);
  });

  it('says the check failed when the request never arrives', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );

    await expect(verifyWill({ code: WILL.code })).rejects.toMatchObject({
      message: WILL_CHECK_FAILED,
      code: 'NETWORK',
    });
  });
});
