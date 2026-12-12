/**
 * The Firebase sender: the service account's signature, the access token it
 * caches, and what each answer from Firebase is taken to mean.
 *
 * Run: npx vitest run src/supabase/functions/notifications
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

import {
  classifyFcmError,
  createFcmSender,
  FCM_SCOPE,
  GOOGLE_TOKEN_URL,
  signServiceAccountJwt,
} from '../fcm';
import type { FcmServiceAccount } from '../push-config';

let account: FcmServiceAccount;
let publicKey: CryptoKey;

function toPem(der: ArrayBuffer): string {
  const base64 = Buffer.from(der).toString('base64');
  return `-----BEGIN PRIVATE KEY-----\n${base64.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
}

function decodeSegment(segment: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  publicKey = pair.publicKey;
  account = {
    projectId: 'navigate-wealth-app',
    clientEmail: 'push@navigate-wealth-app.iam.gserviceaccount.com',
    privateKey: toPem(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  };
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('signServiceAccountJwt', () => {
  it('asserts the service account for the messaging scope, signed with its key', async () => {
    const jwt = await signServiceAccountJwt(account, 1_800_000_000);
    const [header, claims, signature] = jwt.split('.');

    expect(decodeSegment(header)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(decodeSegment(claims)).toEqual({
      iss: account.clientEmail,
      scope: FCM_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    });
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      Buffer.from(signature, 'base64url'),
      new TextEncoder().encode(`${header}.${claims}`),
    );
    expect(valid).toBe(true);
  });
});

describe('createFcmSender', () => {
  it('exchanges the assertion once and reuses the access token until it nears expiry', async () => {
    let now = 1_800_000_000;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === GOOGLE_TOKEN_URL) {
        return jsonResponse(200, { access_token: 'ya29.token', expires_in: 3600 });
      }
      return jsonResponse(200, { name: 'projects/navigate-wealth-app/messages/1' });
    });
    const sender = createFcmSender(account, { fetch: fetchMock as typeof fetch, now: () => now });

    expect(await sender.send({ token: 'abc' })).toEqual({
      status: 'accepted',
      messageId: 'projects/navigate-wealth-app/messages/1',
    });
    await sender.send({ token: 'abc' });
    const exchanges = () =>
      fetchMock.mock.calls.filter(([url]) => String(url) === GOOGLE_TOKEN_URL).length;
    expect(exchanges()).toBe(1);

    now += 3600;
    await sender.send({ token: 'abc' });
    expect(exchanges()).toBe(2);

    const sendCall = fetchMock.mock.calls.find(([url]) => String(url).includes('messages:send'))!;
    expect(String(sendCall[0])).toBe(
      'https://fcm.googleapis.com/v1/projects/navigate-wealth-app/messages:send',
    );
    const init = sendCall[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer ya29.token');
    expect(JSON.parse(String(init.body))).toEqual({ message: { token: 'abc' } });
  });

  it('reads an unregistered token from Firebase error details', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) =>
      String(url) === GOOGLE_TOKEN_URL
        ? jsonResponse(200, { access_token: 't', expires_in: 3600 })
        : jsonResponse(404, {
            error: {
              code: 404,
              status: 'NOT_FOUND',
              details: [
                {
                  '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError',
                  errorCode: 'UNREGISTERED',
                },
              ],
            },
          }),
    );
    const sender = createFcmSender(account, { fetch: fetchMock as typeof fetch });

    expect(await sender.send({ token: 'dead' })).toEqual({
      status: 'unregistered',
      httpStatus: 404,
      code: 'UNREGISTERED',
    });
  });

  it('reports a refused token exchange as an auth problem, not a device problem', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(400, { error: 'invalid_grant' }));
    const sender = createFcmSender(account, { fetch: fetchMock as typeof fetch });

    expect(await sender.send({ token: 'abc' })).toEqual({
      status: 'auth',
      httpStatus: 400,
      code: 'TOKEN_EXCHANGE_FAILED',
    });
  });

  it('treats a network failure as one to retry', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === GOOGLE_TOKEN_URL) {
        return jsonResponse(200, { access_token: 't', expires_in: 3600 });
      }
      throw new TypeError('fetch failed');
    });
    const sender = createFcmSender(account, { fetch: fetchMock as typeof fetch });

    expect(await sender.send({ token: 'abc' })).toMatchObject({ status: 'retry', code: 'NETWORK' });
  });

  it('drops a refused access token so the next send exchanges a fresh one', async () => {
    let sends = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === GOOGLE_TOKEN_URL) {
        return jsonResponse(200, { access_token: 't', expires_in: 3600 });
      }
      sends += 1;
      return sends === 1
        ? jsonResponse(401, { error: { status: 'UNAUTHENTICATED' } })
        : jsonResponse(200, { name: 'm' });
    });
    const sender = createFcmSender(account, { fetch: fetchMock as typeof fetch });

    expect(await sender.send({ token: 'abc' })).toMatchObject({ status: 'auth' });
    expect(await sender.send({ token: 'abc' })).toMatchObject({ status: 'accepted' });
    expect(fetchMock.mock.calls.filter(([url]) => String(url) === GOOGLE_TOKEN_URL)).toHaveLength(
      2,
    );
  });
});

describe('classifyFcmError', () => {
  it.each([
    [404, 'UNREGISTERED', 'unregistered'],
    [403, 'SENDER_ID_MISMATCH', 'unregistered'],
    [401, 'THIRD_PARTY_AUTH_ERROR', 'auth'],
    [403, 'PERMISSION_DENIED', 'auth'],
    [429, 'QUOTA_EXCEEDED', 'retry'],
    [503, 'UNAVAILABLE', 'retry'],
    [500, 'INTERNAL', 'retry'],
    [400, 'INVALID_ARGUMENT', 'invalid'],
    [418, 'UNKNOWN', 'error'],
  ])('%i %s is %s', (status, code, expected) => {
    expect(classifyFcmError(status, code)).toBe(expected);
  });
});
