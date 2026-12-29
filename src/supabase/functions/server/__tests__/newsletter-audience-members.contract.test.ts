/** A newsletter to a group with rules goes to the clients who match when it is sent. */
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
const lookUp = vi.hoisted(() => vi.fn());
vi.mock('../client-management-service.ts', () => ({
  ClientsService: class {
    getAllClients = lookUp;
  },
}));
vi.mock('../communication-messaging.ts', () => ({
  getAllClients: async () => [
    { id: 'c1', email: 'left@example.com' },
    { id: 'c2', email: 'joined@example.com', name: 'Thandiwe Right' },
  ],
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { kvStore } from './helpers/contract-harness.ts';
import { resolveAudience, SUBSCRIBER_LIST_ID } from '../newsletter-studio-audience.ts';

const born = (id: string, dateOfBirth: string) => ({
  id,
  profile: { personalInformation: { dateOfBirth } },
});

beforeEach(() => {
  kvStore.clear();
  kvStore.set('communication:groups:retired', {
    id: 'retired',
    clientIds: ['c1'],
    filterConfig: { ageFilters: [{ min: 60 }] },
  });
});

it('and not to the ones who matched when the group was last looked at', async () => {
  lookUp.mockResolvedValue([born('c1', '1990-01-01'), born('c2', '1950-01-01')]);
  const { items } = await resolveAudience(['retired']);
  expect(items.map(({ email }) => email)).toEqual(['joined@example.com']);
});

// Anybody can type an address into the form on the website.
it('and to a client whose own sign-up waits for a confirmation, unless they had left', async () => {
  lookUp.mockResolvedValue([born('c1', '1950-01-01'), born('c2', '1950-01-01')]);
  const waiting = { confirmed: false, active: false, subscribedAt: '2026-12-27T08:00:00Z' };
  kvStore.set('newsletter:joined@example.com', { ...waiting, email: 'joined@example.com' });
  kvStore.set('newsletter:left@example.com', {
    ...waiting,
    email: 'left@example.com',
    unsubscribedAt: '2026-05-01T08:00:00Z',
  });
  const { items, excludedUnsubscribed } = await resolveAudience(['retired']);
  expect(items.map(({ email }) => email)).toEqual(['joined@example.com']);
  expect(excludedUnsubscribed).toBe(1);
});

it('and waits while the clients cannot be read', async () => {
  lookUp.mockRejectedValue(new Error('down'));
  await expect(resolveAudience(['retired'])).rejects.toMatchObject({ statusCode: 503 });
});

// The subscriber's record keeps the name somebody signed up with.
it('and greets a client by the name on their file, also one that was corrected since', async () => {
  const signedUp = { confirmed: true, active: true, subscribedAt: '2026-05-01T08:00:00Z' };
  for (const [email, name] of [
    ['joined@example.com', 'Tandiwe Wrong'],
    ['reader@example.com', 'Sam Reader'],
  ]) {
    kvStore.set(`newsletter:${email}`, { ...signedUp, email, name });
  }
  kvStore.set(`communication:groups:${SUBSCRIBER_LIST_ID}`, {
    id: SUBSCRIBER_LIST_ID,
    clientIds: ['c2'],
  });
  const { items } = await resolveAudience([SUBSCRIBER_LIST_ID]);
  expect(items.map(({ email, name, firstName }) => [email, name, firstName]).sort()).toEqual([
    ['joined@example.com', 'Thandiwe Right', 'Thandiwe'],
    ['reader@example.com', 'Sam Reader', 'Sam'],
  ]);
});
