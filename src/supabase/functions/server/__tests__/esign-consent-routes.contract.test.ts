/**
 * The consent wording a signer agrees to, and its versions
 * ========================================================
 *
 * What somebody signed may never change afterwards. So a wording that has been
 * published stays as it was for good: a new wording is a new version, and the
 * old one can still be read by whoever has to show what was agreed to. Only a
 * super admin publishes or chooses one.
 *
 * Real collaborators: the routes, the registry and the role gates against the
 * in-memory KV. Only Supabase's sign-in client is a stand-in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const supa = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
  return { role: 'super_admin' as string | null };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async () =>
        supa.role
          ? { data: { user: { id: 'lerato', app_metadata: { role: supa.role } } }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } },
    },
    rpc: async () => ({
      data: { allowed: true, remaining: 119, resetAt: 4_000_000_000_000, blocked: false },
      error: null,
    }),
  }),
}));
vi.mock('../auth-mw.ts', async () => ({
  ...(await vi.importActual<typeof import('../auth-mw.ts')>('../auth-mw.ts')),
  enforceAccountSecurity: vi.fn(async () => undefined),
}));

import { kvStore, request } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { getConsentByVersion } from '../esign-consent-registry.ts';
import app from '../esign-consent-routes.ts';

type Version = { id: string; text: string; summary?: string; published_by: string };
const read = async (path: string) => {
  const answer = await request(app, path);
  return { status: answer.status, body: await answer.json() };
};
const post = async (path: string, body?: unknown, raw?: string) => {
  const answer = await request(app, path, { method: 'POST', body, raw });
  return { status: answer.status, body: await answer.json() };
};
const publish = (id: string, text: string, summary?: string) =>
  post('/consent/versions', { id, text, summary });

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  supa.role = 'super_admin';
});

describe('the wording in force', () => {
  it('is there from the first day, and stays the same however often it is read', async () => {
    const first = await read('/consent/active');
    expect(first.status).toBe(200);
    expect(first.body.id).toBe('v1.0.0');
    expect(first.body.text).toContain('Electronic Communications and Transactions Act 25');
    const stored = structuredClone(kvStore.get('esign:consent:version:v1.0.0'));
    expect((await read('/consent/active')).body).toEqual(first.body);
    expect(kvStore.get('esign:consent:version:v1.0.0')).toEqual(stored);
  });

  it('is the newest one published, and older ones can still be read', async () => {
    const first = (await read('/consent/active')).body;
    const { status, body } = await publish('v1.1.0', '  I agree, in newer words.  ', ' Shorter. ');
    expect(status).toBe(201);
    expect(body.version).toMatchObject({
      id: 'v1.1.0',
      text: 'I agree, in newer words.',
      summary: 'Shorter.',
      published_by: 'lerato',
    });
    expect((await read('/consent/active')).body.id).toBe('v1.1.0');

    const list = (await read('/consent/versions')).body;
    expect(list.active_id).toBe('v1.1.0');
    expect(list.versions.map((v: Version) => v.id)).toEqual(['v1.0.0', 'v1.1.0']);
    // A document sent under the first wording is still shown with it.
    expect((await getConsentByVersion('v1.0.0')).text).toBe(first.text);
    // One from before versions were kept is shown with the wording in force.
    expect((await getConsentByVersion(undefined)).id).toBe('v1.1.0');
  });

  it('can be an earlier one again', async () => {
    await read('/consent/active');
    await publish('v1.1.0', 'I agree, in newer words.');
    const { status, body } = await post('/consent/versions/v1.0.0/activate');
    expect([status, body.version.id]).toEqual([200, 'v1.0.0']);
    expect((await read('/consent/active')).body.id).toBe('v1.0.0');
    expect((await read('/consent/versions')).body.versions).toHaveLength(2);
  });
});

describe('what is refused', () => {
  it('to change a wording that was published', async () => {
    await publish('v1.1.0', 'I agree.');
    const { status, body } = await publish('v1.1.0', 'I agree to something else.');
    expect(status).toBe(400);
    expect(body.error).toContain('already exists and is immutable');
    expect((await read('/consent/active')).body.text).toBe('I agree.');
  });

  it('to choose a version that nobody published', async () => {
    await read('/consent/active');
    const { status, body } = await post('/consent/versions/v9/activate');
    expect([status, body.error]).toEqual([400, 'Consent version v9 not found']);
    expect((await read('/consent/active')).body.id).toBe('v1.0.0');
  });

  it('a version without a number or without words', async () => {
    for (const body of [{ text: 'I agree.' }, { id: 'v2' }, { id: ' ', text: ' ' }]) {
      const answer = await post('/consent/versions', body);
      expect([answer.status, answer.body.error]).toEqual([400, 'id and text are required']);
    }
    expect((await post('/consent/versions', undefined, 'no json')).body.error).toBe(
      'Invalid JSON body',
    );
  });

  it.each([
    [null, 401, 401],
    ['client', 403, 403],
    ['admin', 200, 403],
  ])('to %s: reading the list %i, publishing %i', async (role, list, publishing) => {
    supa.role = role;
    expect((await read('/consent/versions')).status).toBe(list);
    expect((await publish('v2', 'I agree.')).status).toBe(publishing);
    expect((await post('/consent/versions/v1.0.0/activate')).status).toBe(publishing);
    expect(kvStore.has('esign:consent:version:v2')).toBe(false);
  });
});

it('says so when the wording cannot be read', async () => {
  const stored = vi.mocked(kv.get).getMockImplementation()!;
  vi.mocked(kv.get).mockImplementation(async (key) => {
    if (key.startsWith('esign:consent:')) throw new Error('database unavailable');
    return stored(key);
  });
  try {
    expect((await read('/consent/active')).status).toBe(500);
    expect((await read('/consent/versions')).status).toBe(500);
  } finally {
    vi.mocked(kv.get).mockImplementation(stored);
  }
});
