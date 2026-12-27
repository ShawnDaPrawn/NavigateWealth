/**
 * "Notifications on this device" is on a page a client can open. It used to sit
 * only on a page no route had, so nobody could ever turn notifications on.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ config: vi.fn(), test: vi.fn() }));
vi.mock('../../../utils/push/pushApi', () => ({ pushApi: server }));
vi.mock('../../../utils/push/webPush', () => ({
  webPushSupport: () => 'supported',
  webPushState: () => 'off',
}));
vi.mock('../../../utils/auth/securityService', () => ({
  securityService: {
    getSecurityStatus: async () => ({ twoFactorEnabled: false }),
    getActivityLogs: async () => [],
  },
}));
const account = vi.hoisted(() => ({ role: 'client' }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'client@example.test', ...account } }),
}));

import { SecuritySettingsPage } from '../SecuritySettingsPage';

const openPage = async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SecuritySettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('No recent activity found.');
};

beforeEach(() => {
  vi.clearAllMocks();
  account.role = 'client';
  server.config.mockResolvedValue({ enabled: true, web: { vapidKey: 'key' } });
});

it('offers a client notifications on this device', async () => {
  await openPage();
  expect(await screen.findByRole('switch', { name: 'Notifications on this device' })).toBeTruthy();
});

it('says nothing about them until the server has push switched on', async () => {
  server.config.mockResolvedValue({ enabled: false, web: null });
  await openPage();
  await waitFor(() => expect(server.config).toHaveBeenCalled());
  expect(screen.queryByTestId('push-device-card')).toBeNull();
});

it('does not offer them to staff, whom the server never notifies', async () => {
  account.role = 'admin';
  await openPage();
  expect(server.config).not.toHaveBeenCalled();
  expect(screen.queryByTestId('push-device-card')).toBeNull();
});
