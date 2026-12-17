/**
 * An integration page belongs to its provider (design PM-Map, "five tabs
 * become four"): the Integrations tab and its connections list are gone, an
 * old link to the list opens the Providers list, and an integration page's
 * back link opens its provider's page.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  fetchIntegrationProviders: vi.fn(),
  fetchPortalConnections: vi.fn(),
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    productManagementApi: new Proxy(actual.productManagementApi, {
      get: (target, key: string) =>
        key in api ? api[key as keyof typeof api] : target[key as keyof typeof target],
    }),
  };
});

import { IntegrationsTab } from '../IntegrationsTab';

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}

function renderAt(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <QueryClientProvider client={client}>
            <IntegrationsTab />
            <Where />
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  return render(<RouterProvider router={router} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchPortalConnections.mockResolvedValue([]);
});

describe('IntegrationsTab', () => {
  it('opens the Providers list from an old link to the connections list', async () => {
    api.fetchIntegrationProviders.mockResolvedValue([]);
    renderAt('/?module=product-management&tab=integrations');
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toBe(
        '?module=product-management&tab=providers',
      ),
    );
  });

  it('goes back to the provider’s page, not to a list of integrations', async () => {
    api.fetchIntegrationProviders.mockRejectedValue(new Error('Request failed (400)'));
    renderAt('/?module=product-management&tab=integrations&integration=ag&section=review');
    expect(await screen.findByText('Unable to load this integration')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Providers' }));
    expect(screen.getByTestId('where').textContent).toBe(
      '?module=product-management&tab=providers&provider=ag',
    );
  });
});
