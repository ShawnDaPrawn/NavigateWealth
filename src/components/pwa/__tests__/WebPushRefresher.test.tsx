/**
 * The push housekeeper on portal pages: in the store app it listens for taps
 * at once and refreshes later; in a browser it only refreshes, later.
 *
 * Run: npx vitest run src/components/pwa
 */
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ native: false }));
vi.mock('../../../utils/platform/nativeApp', () => ({ isNativeApp: () => platform.native }));

const push = vi.hoisted(() => ({
  listen: vi.fn(),
  refreshNative: vi.fn(),
  refreshWeb: vi.fn(),
  stop: vi.fn(),
}));
vi.mock('../../../utils/push/nativePush', () => ({
  listenForNativePush: push.listen,
  refreshNativePush: push.refreshNative,
}));
vi.mock('../../../utils/push/webPush', () => ({ refreshWebPush: push.refreshWeb }));
vi.mock('../../../utils/push/pushApi', () => ({ pushApi: { config: vi.fn() } }));

const auth = vi.hoisted(() => ({ user: { id: 'user-1' } as { id: string } | null }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: auth.user }) }));

import { WebPushRefresher } from '../WebPushRefresher';

function mount() {
  return render(
    <MemoryRouter>
      <WebPushRefresher />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  auth.user = { id: 'user-1' };
  push.listen.mockResolvedValue(push.stop);
  push.refreshNative.mockResolvedValue('skipped');
  push.refreshWeb.mockResolvedValue('skipped');
});

afterEach(() => vi.useRealTimers());

describe('WebPushRefresher', () => {
  it('in the store app, listens for taps at once and refreshes after five seconds', async () => {
    platform.native = true;
    const { unmount } = mount();
    expect(push.listen).toHaveBeenCalledTimes(1);
    expect(push.refreshNative).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(push.refreshNative).toHaveBeenCalledTimes(1);
    expect(push.refreshNative).toHaveBeenCalledWith(expect.any(Number), 'user-1');
    expect(push.refreshWeb).not.toHaveBeenCalled();

    unmount();
    expect(push.stop).toHaveBeenCalled();
  });

  it('in a browser, only refreshes, after five seconds', async () => {
    platform.native = false;
    mount();
    expect(push.listen).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(push.refreshWeb).toHaveBeenCalledTimes(1);
    expect(push.refreshNative).not.toHaveBeenCalled();
  });

  it('runs again for a different signed-in person, so the device follows the account', async () => {
    platform.native = false;
    const view = mount();
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(push.refreshWeb).toHaveBeenLastCalledWith(
      expect.any(Function),
      expect.any(Number),
      'user-1',
    );

    auth.user = { id: 'user-2' };
    view.rerender(
      <MemoryRouter>
        <WebPushRefresher />
      </MemoryRouter>,
    );
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(push.refreshWeb).toHaveBeenCalledTimes(2);
    expect(push.refreshWeb).toHaveBeenLastCalledWith(
      expect.any(Function),
      expect.any(Number),
      'user-2',
    );
  });
});
