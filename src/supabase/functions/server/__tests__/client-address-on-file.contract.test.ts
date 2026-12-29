// @vitest-environment node
/**
 * A client's mail goes to the address of their account, or to the relative's
 * mailbox they are linked to. The file and an open application show a copy of
 * it. Another address could be typed over that copy: it was stored and shown,
 * and every email, the one with the link to set a password included, still went
 * to the first one. The link itself went back and forth with a whole-record save.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';
import { kvStore, makeRoleGate, request } from './helpers/contract-harness.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => undefined } }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../email-service.ts', () => ({}));

const { default: profileRoutes } = await import('../client-management-profile-crud-routes.ts');
const { updateStoredPrimaryEmail } = await import('../security-shared.ts');
const app = new Hono();
app.use('*', makeRoleGate(['admin', 'client'], 'FORBIDDEN'));
app.route('/', profileRoutes);

const client = '11111111-1111-4111-8111-111111111111';
const key = `user_profile:${client}:personal_info`;
const own = 'sam@example.invalid';
const other = 'somebody.else@example.invalid';
const link = {
  contactEmail: 'parent@example.invalid',
  signInEmail: 'parent+sam@example.invalid',
  linkedAt: '2026-01-01T00:00:00.000Z',
};
const CALLERS = [
  ['the client', { as: 'client', user: client }],
  ['staff', { as: 'admin', user: 'staff-1' }],
] as const;
type Caller = (typeof CALLERS)[number][1];

const onFile = () => kvStore.get(key) as Record<string, unknown>;
async function save(caller: Caller, data: Record<string, unknown>, mode = 'merge') {
  const body = { key, data, mode };
  const response = await request(app, '/personal-info', { method: 'POST', body, ...caller });
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: Record<string, unknown> }).data;
}

beforeEach(() => {
  kvStore.clear();
  kvStore.set(key, { userId: client, email: own, phoneNumber: '0820000000' });
});

describe.each(CALLERS)('a client’s file saved by %s', (_who, caller) => {
  it('keeps the address their mail goes to, and stores the rest', async () => {
    const answer = await save(caller, { email: other, phoneNumber: '0830000000' });
    expect(answer).toMatchObject({ email: own, phoneNumber: '0830000000' });
    expect(onFile()).toMatchObject({ email: own, phoneNumber: '0830000000' });
  });

  it('keeps it when the whole record is sent without it, or with another one', async () => {
    await save(caller, { firstName: 'Sam' }, 'replace');
    expect(onFile()).toMatchObject({ email: own, firstName: 'Sam' });
    await save(caller, { firstName: 'Sam', email: other }, 'replace');
    expect(onFile().email).toBe(own);
  });

  it('keeps it where an import or a sign-up stored it, one level down', async () => {
    kvStore.set(key, { userId: client, personalInformation: { firstName: 'Sam', email: own } });
    await save(caller, { email: other, personalInformation: { email: other, gender: 'Male' } });
    expect(onFile()).toMatchObject({
      email: own,
      personalInformation: { firstName: 'Sam', email: own, gender: 'Male' },
    });
  });

  it('neither makes, changes nor removes the link to a relative’s mailbox', async () => {
    await save(caller, { sharedEmail: { ...link, contactEmail: other } });
    expect(onFile()).not.toHaveProperty('sharedEmail');
    kvStore.set(key, { userId: client, email: link.contactEmail, sharedEmail: link });
    await save(caller, { sharedEmail: { ...link, contactEmail: other } });
    expect(onFile().sharedEmail).toEqual(link);
    await save(caller, { firstName: 'Sam' }, 'replace');
    expect(onFile()).toMatchObject({ sharedEmail: link, email: link.contactEmail });
  });

  it('takes the address of a file that has none yet', async () => {
    kvStore.set(key, { userId: client, firstName: 'Sam' });
    await save(caller, { email: own });
    expect(onFile().email).toBe(own);
  });

  it('keeps it on the older route as well', async () => {
    const body = { userId: client, email: other, firstName: 'Samuel' };
    const response = await request(app, '/', { method: 'PUT', body, ...caller });
    expect(response.status).toBe(200);
    expect(onFile()).toMatchObject({ email: own, firstName: 'Samuel' });
  });
});

describe('an address that was changed with a code', () => {
  const application = (id: string) =>
    kvStore.get(`application:${id}`) as Record<string, Record<string, unknown>>;
  const apply = (id: string, status: string, more = {}) =>
    kvStore.set(`application:${id}`, {
      id,
      user_id: client,
      status,
      application_data: { firstName: 'Sam', emailAddress: own },
      ...more,
    });

  it('is the one on the file wherever it is read', async () => {
    kvStore.set(key, {
      userId: client,
      personalInformation: { firstName: 'Sam', email: own },
      contactInformation: { email: own, city: 'Example' },
    });
    await updateStoredPrimaryEmail(client, other);
    expect(onFile()).toMatchObject({
      email: other,
      personalInformation: { firstName: 'Sam', email: other },
      contactInformation: { email: other, city: 'Example' },
    });
  });

  it.each(['draft', 'in_progress', 'invited', 'submitted'])(
    'is the one on an application that is %s, with a note of the change',
    async (status) => {
      apply('app-1', status);
      await updateStoredPrimaryEmail(client, other);
      expect(application('app-1')).toMatchObject({
        status,
        application_data: { firstName: 'Sam', emailAddress: other },
        amendments: [{ fields_changed: ['emailAddress'] }],
      });
    },
  );

  it.each(['approved', 'declined'])(
    'leaves an application that was %s as it was',
    async (status) => {
      apply('app-1', status);
      await updateStoredPrimaryEmail(client, other);
      expect(application('app-1').application_data.emailAddress).toBe(own);
      expect(application('app-1')).not.toHaveProperty('amendments');
    },
  );

  it('is not brought back by the save of a page that still shows the old one', async () => {
    kvStore.set(key, { userId: client, email: link.contactEmail, sharedEmail: link });
    const opened = onFile();
    await updateStoredPrimaryEmail(client, own);
    await save(CALLERS[1][1], { ...opened, firstName: 'Sam' });
    expect(onFile()).toMatchObject({ email: own, firstName: 'Sam' });
    expect(onFile()).not.toHaveProperty('sharedEmail');
  });
});
