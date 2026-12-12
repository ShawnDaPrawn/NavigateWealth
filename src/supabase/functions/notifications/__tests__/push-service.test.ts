/**
 * Sending a kind to a person's devices: what each platform is sent, what a
 * refused token does to the device list, and that no outcome throws.
 *
 * Run: npx vitest run src/supabase/functions/notifications
 */
import { describe, expect, it } from 'vitest';

import { PUSH_KINDS } from '../../../../shared/notifications/pushKinds';
import { buildMessage, MAX_INVALID_FAILURES, sendPushToUser } from '../push-service';
import { createFakeStore, createScriptedSender, TOKEN_A, TOKEN_B, TOKEN_C } from './fakes';

const USER = 'user-1';

describe('buildMessage', () => {
  it('sends a browser data only, so the service worker draws it', () => {
    const message = buildMessage({ platform: 'web', token: TOKEN_A }, 'test', '/dashboard', 'n1');
    expect(message).toEqual({
      token: TOKEN_A,
      data: {
        kind: 'test',
        title: PUSH_KINDS.test.title,
        body: PUSH_KINDS.test.body,
        link: '/dashboard',
        id: 'n1',
      },
      webpush: { headers: { Urgency: 'high', TTL: '86400' } },
    });
    expect(message).not.toHaveProperty('notification');
  });

  it('sends a phone a notification block the system shows while the app is closed', () => {
    const android = buildMessage({ platform: 'android', token: TOKEN_A }, 'test', '/x', 'n1');
    expect(android).toMatchObject({
      notification: { title: PUSH_KINDS.test.title, body: PUSH_KINDS.test.body },
      data: { kind: 'test', link: '/x', id: 'n1' },
      android: { priority: 'HIGH' },
    });
    const ios = buildMessage({ platform: 'ios', token: TOKEN_A }, 'test', '/x', 'n1');
    expect(ios).toMatchObject({
      notification: { title: PUSH_KINDS.test.title },
      apns: { payload: { aps: { sound: 'default' } } },
    });
  });
});

describe('sendPushToUser', () => {
  it('records not_configured and sends nothing when there is no service account', async () => {
    const { store, logs } = createFakeStore();
    await store.registerDevice({ userId: USER, token: TOKEN_A, platform: 'web', label: null });

    const result = await sendPushToUser({ store, sender: null }, USER, 'test');

    expect(result.status).toBe('not_configured');
    expect(logs).toMatchObject([{ user_id: USER, kind: 'test', status: 'not_configured' }]);
  });

  it('records no_devices for a person who has not turned notifications on', async () => {
    const { store, logs } = createFakeStore();
    const { sender, sent } = createScriptedSender();

    const result = await sendPushToUser({ store, sender }, USER, 'test');

    expect(result.status).toBe('no_devices');
    expect(sent).toEqual([]);
    expect(logs).toMatchObject([{ status: 'no_devices', device_id: null }]);
  });

  it('sends to every active device and logs each, without the text', async () => {
    const { store, logs } = createFakeStore();
    await store.registerDevice({ userId: USER, token: TOKEN_A, platform: 'web', label: null });
    await store.registerDevice({ userId: USER, token: TOKEN_B, platform: 'android', label: null });
    await store.registerDevice({
      userId: 'someone-else',
      token: TOKEN_C,
      platform: 'web',
      label: null,
    });
    const { sender, sent } = createScriptedSender();

    const result = await sendPushToUser({ store, sender, requestId: 'req-1' }, USER, 'test');

    expect(result).toMatchObject({
      status: 'sent',
      devices: 2,
      accepted: 2,
      failed: 0,
      revoked: 0,
      retry: false,
    });
    expect(result.acceptedDeviceIds).toHaveLength(2);
    expect(sent.map((m) => m.token).sort()).toEqual([TOKEN_A, TOKEN_B].sort());
    expect(logs).toHaveLength(2);
    for (const entry of logs) {
      expect(entry).toMatchObject({ status: 'accepted', kind: 'test', request_id: 'req-1' });
      expect(JSON.stringify(entry)).not.toContain(PUSH_KINDS.test.body);
    }
  });

  it('revokes a token Firebase calls unregistered at once', async () => {
    const { store, devices, logs } = createFakeStore();
    await store.registerDevice({ userId: USER, token: TOKEN_A, platform: 'web', label: null });
    const { sender } = createScriptedSender({
      [TOKEN_A]: { status: 'unregistered', httpStatus: 404, code: 'UNREGISTERED' },
    });

    const result = await sendPushToUser({ store, sender }, USER, 'test');

    expect(result).toMatchObject({ status: 'failed', revoked: 1 });
    expect(devices[0].revoked_reason).toBe('unregistered');
    expect(logs[0]).toMatchObject({ status: 'rejected', error: 'unregistered:UNREGISTERED:404' });
  });

  it(`gives up on a malformed-token answer only after ${MAX_INVALID_FAILURES} in a row`, async () => {
    const { store, devices } = createFakeStore();
    await store.registerDevice({ userId: USER, token: TOKEN_A, platform: 'web', label: null });
    const { sender } = createScriptedSender({
      [TOKEN_A]: { status: 'invalid', httpStatus: 400, code: 'INVALID_ARGUMENT' },
    });

    for (let i = 1; i < MAX_INVALID_FAILURES; i += 1) {
      await sendPushToUser({ store, sender }, USER, 'test');
      expect(devices[0].revoked_reason).toBeNull();
    }
    await sendPushToUser({ store, sender }, USER, 'test');
    expect(devices[0].revoked_reason).toBe('invalid');
  });

  it('keeps a token through a Firebase outage or a credentials problem', async () => {
    const { store, devices, logs } = createFakeStore();
    await store.registerDevice({ userId: USER, token: TOKEN_A, platform: 'web', label: null });
    await store.registerDevice({ userId: USER, token: TOKEN_B, platform: 'ios', label: null });
    const { sender } = createScriptedSender({
      [TOKEN_A]: { status: 'retry', httpStatus: 503, code: 'UNAVAILABLE' },
      [TOKEN_B]: { status: 'auth', httpStatus: 401, code: 'THIRD_PARTY_AUTH_ERROR' },
    });

    const result = await sendPushToUser({ store, sender }, USER, 'test');

    expect(result).toMatchObject({ status: 'failed', failed: 2, revoked: 0 });
    expect(devices.every((d) => d.revoked_reason === null && d.failure_count === 0)).toBe(true);
    expect(logs.map((l) => l.status)).toEqual(['failed', 'failed']);
  });

  it('resets the failure count once a send gets through', async () => {
    const { store, devices } = createFakeStore();
    await store.registerDevice({ userId: USER, token: TOKEN_A, platform: 'web', label: null });
    devices[0].failure_count = 2;

    await sendPushToUser({ store, sender: createScriptedSender().sender }, USER, 'test');

    expect(devices[0].failure_count).toBe(0);
  });

  it('never throws: a sender that throws and a log that fails become a result', async () => {
    const { store } = createFakeStore();
    await store.registerDevice({ userId: USER, token: TOKEN_A, platform: 'web', label: null });
    store.log = async () => {
      throw new Error('database down');
    };
    const notes: string[] = [];
    const sender = {
      send: async () => {
        throw new Error('boom');
      },
    };

    const result = await sendPushToUser(
      { store, sender, log: (message) => notes.push(message) },
      USER,
      'test',
    );

    expect(result).toMatchObject({ status: 'failed', failed: 1 });
    expect(notes).toContain('push_delivery_log write failed');
  });

  it('opens the kind’s own link when the one given is not a portal path', async () => {
    const { store } = createFakeStore();
    await store.registerDevice({ userId: USER, token: TOKEN_A, platform: 'web', label: null });
    const { sender, sent } = createScriptedSender();

    await sendPushToUser({ store, sender }, USER, 'test', { link: 'https://evil.example/' });

    expect((sent[0].data as Record<string, string>).link).toBe(PUSH_KINDS.test.link);
  });
});
