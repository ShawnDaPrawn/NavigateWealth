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
    { id: 'c2', email: 'joined@example.com' },
  ],
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { kvStore } from './helpers/contract-harness.ts';
import { resolveAudience } from '../newsletter-studio-audience.ts';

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
