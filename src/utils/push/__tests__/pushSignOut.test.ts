// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ remove: vi.fn() }));
vi.mock('../pushApi', () => ({ pushApi: server }));

import { forgetPushDeviceOnSignOut, SIGN_OUT_PUSH_TIMEOUT_MS } from '../pushSignOut';

beforeEach(() => {
  window.localStorage.clear();
  server.remove.mockReset();
  vi.useRealTimers();
});

describe('forgetPushDeviceOnSignOut', () => {
  it('does nothing for a browser that never turned notifications on', async () => {
    await forgetPushDeviceOnSignOut();
    expect(server.remove).not.toHaveBeenCalled();
  });

  it('tells the server to stop, and forgets the token here', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    window.localStorage.setItem('nw.push.webTokenOwner', 'user-a');
    server.remove.mockResolvedValue({ removed: true });

    await forgetPushDeviceOnSignOut();

    expect(server.remove).toHaveBeenCalledWith({ token: 'fcm-token-1', reason: 'signed_out' });
    expect(window.localStorage.getItem('nw.push.webToken')).toBeNull();
    expect(window.localStorage.getItem('nw.push.webTokenOwner')).toBeNull();
  });

  it('never fails a sign-out when the server refuses', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    server.remove.mockRejectedValue(new Error('offline'));
    await expect(forgetPushDeviceOnSignOut()).resolves.toBeUndefined();
  });

  it('never holds a sign-out up past its timeout', async () => {
    vi.useFakeTimers();
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    server.remove.mockReturnValue(new Promise(() => undefined));

    const done = forgetPushDeviceOnSignOut();
    await vi.advanceTimersByTimeAsync(SIGN_OUT_PUSH_TIMEOUT_MS);

    await expect(done).resolves.toBeUndefined();
  });
});
