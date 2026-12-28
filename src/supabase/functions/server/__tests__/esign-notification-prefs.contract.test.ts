/**
 * What a sender hears about their documents: the choice they made, and the
 * daily summary of everything that was held back for it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
const mail = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../email-service.ts', async (importActual) => ({
  ...(await importActual<typeof import('../email-service.ts')>()),
  sendEmail: mail.send,
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: id === 'left' ? null : { id, email: `${id}@example.com` } },
        }),
      },
    },
  }),
}));

import {
  flushDigests,
  getPreferences,
  queueForDigest,
  setPreferences,
  shouldDeliverSenderEvent,
  type SenderEvent,
  type SenderNotificationMode,
} from '../esign-notification-prefs.ts';

const waiting = () =>
  [...kvStore.keys()].filter((key) => key.startsWith('esign:notify:digest:')).length;
const hold = (userId: string, envelopeTitle: string) =>
  queueForDigest({
    userId,
    event: 'signer.signed',
    envelopeId: envelopeTitle,
    envelopeTitle,
    subject: `Progress: ${envelopeTitle}`,
    body: `Someone signed ${envelopeTitle}`,
  });

const START = Date.parse('2026-12-14T08:00:00Z');
const HOUR = 60 * 60 * 1000;
const at = (hours: number) => vi.setSystemTime(START + hours * HOUR);

beforeEach(() => {
  kvStore.clear();
  mail.send.mockReset().mockResolvedValue(true);
  vi.useFakeTimers({ now: START, toFake: ['Date'] });
});
afterEach(() => vi.useRealTimers());

describe('what the sender chose', () => {
  const now = { deliver: true, digest: false };
  const later = { deliver: false, digest: true };
  const never = { deliver: false, digest: false };

  it.each<[SenderNotificationMode, SenderEvent, typeof now]>([
    ['every_event', 'signer.signed', now],
    ['every_event', 'envelope.stuck', now],
    ['completion_only', 'signer.signed', never],
    ['completion_only', 'signer.viewed', never],
    ['completion_only', 'envelope.stuck', never],
    ['completion_only', 'envelope.completed', now],
    ['completion_only', 'signer.declined', now],
    ['completion_only', 'envelope.expired', now],
    ['digest', 'signer.signed', later],
    ['off', 'envelope.completed', never],
  ])('"%s" and %s', async (mode, event, expected) => {
    await setPreferences('sam', { mode });
    expect(await shouldDeliverSenderEvent('sam', event)).toMatchObject({ ...expected, mode });
  });

  it('is every event until they choose, and one event can differ from the rest', async () => {
    expect((await getPreferences('sam')).mode).toBe('every_event');
    await setPreferences('sam', { mode: 'off', perEvent: { 'envelope.expired': true } });
    await setPreferences('sam', { perEvent: { 'signer.signed': false } });
    expect(await getPreferences('sam')).toMatchObject({
      mode: 'off',
      perEvent: { 'envelope.expired': true, 'signer.signed': false },
    });
    expect(await shouldDeliverSenderEvent('sam', 'envelope.expired')).toMatchObject(now);
    await setPreferences('sam', { mode: 'every_event' });
    expect(await shouldDeliverSenderEvent('sam', 'signer.signed')).toMatchObject(never);
  });
});

describe('the daily summary', () => {
  it('is one email a person with everything that waited, sent once', async () => {
    await hold('sam', 'First document');
    await hold('kim', 'Third document');
    at(20);
    await hold('sam', 'Second document');
    // A server that has just started looks for waiting digests, at any hour.
    expect(await flushDigests()).toEqual({ usersNotified: 0, entriesSent: 0 });
    at(24);
    expect(await flushDigests()).toEqual({ usersNotified: 2, entriesSent: 3 });
    const sam = mail.send.mock.calls.map(([email]) => email).find((e) => e.to.startsWith('sam'));
    expect(sam.subject).toBe('Daily e-signature digest (2 events)');
    expect(sam.text).toContain('First document');
    expect(sam.text).toContain('Second document');
    expect(sam.text).not.toContain('Third document');

    expect(waiting()).toBe(0);
    expect(await flushDigests()).toEqual({ usersNotified: 0, entriesSent: 0 });
    expect(mail.send).toHaveBeenCalledTimes(2);
  });

  it('keeps what could not be sent for the next day, and still writes to the others', async () => {
    await hold('sam', 'First document');
    await hold('left', 'Old document');
    await hold('kim', 'Third document');
    const refuse = async (email: { to: string; throwOnError?: boolean }) => {
      if (!email.to.startsWith('sam')) return true;
      if (email.throwOnError) throw new Error('provider down');
      return false;
    };
    mail.send.mockImplementation(refuse);
    at(24);
    expect(await flushDigests()).toEqual({ usersNotified: 1, entriesSent: 1 });
    expect(waiting()).toBe(2);

    mail.send.mockReset().mockResolvedValue(true);
    expect(await flushDigests()).toEqual({ usersNotified: 1, entriesSent: 1 });
    expect(mail.send.mock.calls[0][0].text).toContain('First document');
  });
});
