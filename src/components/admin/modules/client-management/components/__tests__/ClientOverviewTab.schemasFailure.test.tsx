/**
 * The adviser's client Overview settles when the policy-schemas read fails.
 *
 * It shares the portal Home's overview hook, and its record page has the same
 * `PortfolioCard`, which opens its own observer of the schemas query and
 * retries a failed one on mount. Before the fix the Overview flipped between
 * its skeleton and the record about once a second while the read kept
 * failing (see `HomeDashboardPage.schemasFailure.test.tsx`).
 *
 * Only the network is stubbed: the hook and the record page are the real ones.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/utils/api';
import { ClientOverviewTab } from '@/components/admin/modules/client-management/components/ClientOverviewTab';
import type { Client } from '@/components/admin/modules/client-management/types';

const SCHEMAS = '/integrations/schemas/batch';
const POLICIES = '/integrations/policies?clientId=client-1';

const client: Client = {
  id: 'client-1',
  firstName: 'Test',
  lastName: 'Client',
  email: 'test@example.com',
  accountStatus: 'approved',
  preferredName: 'Test',
  createdAt: '2024-01-01T00:00:00.000Z',
  applicationStatus: 'approved',
  accountType: 'personal',
  deleted: false,
  suspended: false,
};

let calls: string[] = [];
let policies: unknown[] = [];

beforeEach(() => {
  calls = [];
  policies = [];
  vi.spyOn(api, 'get').mockImplementation(async (endpoint: string) => {
    calls.push(endpoint);
    if (endpoint === SCHEMAS) throw new Error('Not found');
    if (endpoint === POLICIES) return { policies } as never;
    if (endpoint.startsWith('profile/personal-info')) return { success: true, data: {} } as never;
    if (endpoint.startsWith('/fna/batch-status/')) return { success: true, data: [] } as never;
    return { success: true, logs: [], data: [] } as never;
  });
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderRecordOverview() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: 1, retryDelay: 0, refetchOnWindowFocus: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ClientOverviewTab client={client} mode="adviser" onRegisterActions={vi.fn()} />
    </QueryClientProvider>,
  );
}

const schemaReads = () => calls.filter((c) => c === SCHEMAS).length;
const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

describe('client Overview when the schemas read fails', () => {
  it('shows the error, not zero figures, and stays there when the client has policies', async () => {
    policies = [{ id: 'p1', categoryId: 'risk_planning', data: { rp_2: 1_500_000 } }];
    renderRecordOverview();

    expect(await screen.findByText("Couldn't load the overview")).toBeTruthy();
    const reads = schemaReads();
    await settle();

    expect(screen.getByText("Couldn't load the overview")).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Portfolio' })).toBeNull();
    expect(reads).toBeLessThanOrEqual(2);
    expect(schemaReads()).toBe(reads);
  });

  it('shows the record and stays there when there are no policies to read', async () => {
    renderRecordOverview();

    expect(await screen.findByRole('region', { name: 'Portfolio' })).toBeTruthy();
    await settle();
    const reads = schemaReads();
    await settle();

    expect(screen.getByRole('region', { name: 'Portfolio' })).toBeTruthy();
    expect(screen.queryByText("Couldn't load the overview")).toBeNull();
    expect(reads).toBeLessThanOrEqual(4);
    expect(schemaReads()).toBe(reads);
  });
});
