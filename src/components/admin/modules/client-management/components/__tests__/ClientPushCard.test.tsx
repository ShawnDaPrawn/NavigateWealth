/**
 * The client profile's push card: the client's devices, their recent
 * notifications, and stopping one device.
 *
 * Run: npx vitest run src/components/admin/modules/client-management
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ adminOverview: vi.fn(), adminRevoke: vi.fn() }));
vi.mock('../../../../../../utils/push/pushApi', () => ({ pushApi: server }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ClientPushCard } from '../ClientPushCard';

const DEVICE = {
  id: 'dev-1',
  platform: 'web',
  label: 'Chrome on Android',
  createdAt: '2026-12-01T08:00:00Z',
  lastSeenAt: '2026-12-11T08:00:00Z',
  lastSuccessAt: '2026-12-11T09:00:00Z',
  failureCount: 0,
};

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ClientPushCard clientId="client-1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  server.adminOverview.mockResolvedValue({
    devices: [DEVICE],
    history: [
      {
        createdAt: '2026-12-11T09:00:00Z',
        kind: 'esign_request',
        label: 'Document to sign',
        status: 'accepted',
        platform: 'web',
        error: null,
      },
    ],
    outbox: [],
  });
  server.adminRevoke.mockResolvedValue({ removed: true });
});

describe('ClientPushCard', () => {
  it('lists the client’s devices and recent notifications', async () => {
    renderCard();
    expect(await screen.findByText('Chrome on Android')).toBeTruthy();
    expect(server.adminOverview).toHaveBeenCalledWith('client-1');
    expect(screen.getByText('Document to sign')).toBeTruthy();
    expect(screen.getByText('Delivered to Firebase')).toBeTruthy();
  });

  it('says so when no device receives notifications', async () => {
    server.adminOverview.mockResolvedValue({ devices: [], history: [], outbox: [] });
    renderCard();
    expect(await screen.findByText('No device receives notifications.')).toBeTruthy();
    expect(screen.queryByText('Recent notifications')).toBeNull();
  });

  it('stops one device and reloads', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(server.adminRevoke).toHaveBeenCalledWith('client-1', 'dev-1'));
    await waitFor(() => expect(server.adminOverview).toHaveBeenCalledTimes(2));
  });

  it('shows an error, not an empty list, when the read fails', async () => {
    server.adminOverview.mockRejectedValue(new Error('403'));
    renderCard();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not load push notifications.',
    );
    expect(screen.queryByText('No device receives notifications.')).toBeNull();
  });
});
