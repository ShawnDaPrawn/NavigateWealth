/**
 * "Notifications on this device": hidden until push is switched on, and the
 * right words for each state a browser can be in.
 *
 * Run: npx vitest run src/components/client/communication
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));

const server = vi.hoisted(() => ({ config: vi.fn(), test: vi.fn() }));
vi.mock('../../../../utils/push/pushApi', () => ({ pushApi: server }));

const browser = vi.hoisted(() => ({
  support: 'supported' as string,
  state: 'off' as string,
  enable: vi.fn(),
  disable: vi.fn(),
}));
vi.mock('../../../../utils/push/webPush', () => ({
  webPushSupport: () => browser.support,
  webPushState: () => browser.state,
  enableWebPush: browser.enable,
  disableWebPush: browser.disable,
}));

const app = vi.hoisted(() => ({
  state: 'off' as string,
  enable: vi.fn(),
  disable: vi.fn(),
}));
vi.mock('../../../../utils/push/nativePush', () => ({
  nativePushState: async () => app.state,
  enableNativePush: app.enable,
  disableNativePush: app.disable,
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PushDeviceCard } from '../components/PushDeviceCard';

const WEB = {
  apiKey: 'a',
  appId: 'b',
  projectId: 'c',
  messagingSenderId: 'd',
  vapidKey: 'e',
};

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PushDeviceCard />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  browser.support = 'supported';
  browser.state = 'off';
  app.state = 'off';
  server.config.mockResolvedValue({ enabled: true, web: WEB });
});

describe('PushDeviceCard', () => {
  it('shows nothing until push is switched on for the platform', async () => {
    server.config.mockResolvedValue({ enabled: false, web: null });
    const { container } = renderCard();
    await waitFor(() => expect(server.config).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });

  it('in the store app, turns notifications on through the native plugin', async () => {
    browser.support = 'native';
    server.config.mockResolvedValue({ enabled: true, web: null });
    app.enable.mockImplementation(async () => {
      app.state = 'on';
      return { ok: true };
    });
    renderCard();

    fireEvent.click(await screen.findByRole('switch', { name: /notifications on this device/i }));

    await waitFor(() => expect(app.enable).toHaveBeenCalledWith('user-1'));
    expect(browser.enable).not.toHaveBeenCalled();
    expect(await screen.findByText('On for this device')).toBeTruthy();
  });

  it('in the store app, says where to allow notifications when the phone blocks them', async () => {
    browser.support = 'native';
    app.state = 'blocked';
    renderCard();
    expect(await screen.findByText(/phone.s settings/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('shows the switch when the client comes back having allowed notifications', async () => {
    browser.support = 'native';
    app.state = 'blocked';
    renderCard();
    expect(await screen.findByText(/phone.s settings/)).toBeTruthy();

    app.state = 'off';
    document.dispatchEvent(new Event('resume'));

    expect(
      await screen.findByRole('switch', { name: /notifications on this device/i }),
    ).toBeTruthy();
  });

  it('reads the browser again when the tab comes back to the front', async () => {
    browser.state = 'blocked';
    renderCard();
    expect(await screen.findByText(/blocked for this site/)).toBeTruthy();

    browser.state = 'off';
    document.dispatchEvent(new Event('visibilitychange'));

    expect(
      await screen.findByRole('switch', { name: /notifications on this device/i }),
    ).toBeTruthy();
  });

  it('in the store app, shows nothing until push is switched on', async () => {
    browser.support = 'native';
    server.config.mockResolvedValue({ enabled: false, web: null });
    const { container } = renderCard();
    await waitFor(() => expect(server.config).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });

  it('turns notifications on from the switch, with the settings from the server', async () => {
    browser.enable.mockImplementation(async () => {
      browser.state = 'on';
      return { ok: true };
    });
    renderCard();

    fireEvent.click(await screen.findByRole('switch', { name: /notifications on this device/i }));

    expect(browser.enable).toHaveBeenCalledWith(WEB, 'user-1');
    expect(await screen.findByText('On for this device')).toBeTruthy();
    expect(screen.getByRole('button', { name: /send a test notification/i })).toBeTruthy();
  });

  it('sends a test once it is on', async () => {
    browser.state = 'on';
    server.test.mockResolvedValue({ status: 'sent' });
    renderCard();

    fireEvent.click(await screen.findByRole('button', { name: /send a test notification/i }));

    expect(server.test).toHaveBeenCalled();
  });

  it('turns it off from the switch', async () => {
    browser.state = 'on';
    browser.disable.mockImplementation(async () => {
      browser.state = 'off';
    });
    renderCard();

    fireEvent.click(await screen.findByRole('switch', { name: /notifications on this device/i }));

    expect(browser.disable).toHaveBeenCalledWith(WEB);
    expect(await screen.findByText('Off')).toBeTruthy();
  });

  it('explains the Home Screen step on an iPhone in Safari', async () => {
    browser.support = 'needs-install';
    renderCard();
    expect(await screen.findByText(/Add to Home Screen/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('says where to unblock when the browser has blocked the site', async () => {
    browser.state = 'blocked';
    renderCard();
    expect(await screen.findByText(/blocked for this site/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('says so when the browser cannot show notifications', async () => {
    browser.support = 'unsupported';
    renderCard();
    expect(await screen.findByText(/cannot show notifications/)).toBeTruthy();
  });

  it('never says what a notification will contain beyond that there is something to see', async () => {
    renderCard();
    expect(await screen.findByText(/never shows your details/)).toBeTruthy();
  });
});
