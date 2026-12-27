/**
 * A mapping that is not there yet. Shown as an empty one it could be saved,
 * and would replace the mapping that is stored.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@/test/utils';

const api = vi.hoisted(() => ({ fetchIntegrationConfig: vi.fn() }));
vi.mock('../../api', () => ({ productManagementApi: api }));

import { useMappingDraft } from '../useMappingDraft';

const FIELDS = [{ id: 'value', name: 'Fund value', type: 'currency' as const, required: true }];

function draftOf(providerId: string | null) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useMappingDraft(providerId, 'retirement_pre', FIELDS), { wrapper });
}

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('useMappingDraft', () => {
  it('is still loading while the load waits for the connection', async () => {
    api.fetchIntegrationConfig.mockResolvedValue({
      fieldBindings: [{ targetFieldId: 'value', columnName: 'Market value' }],
    });
    onlineManager.setOnline(false);
    const { result } = draftOf('alpha');
    expect(api.fetchIntegrationConfig).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ isLoading: true, loadError: null });

    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.bindings[0]).toMatchObject({ columnName: 'Market value' });
  });

  it('is not loading while no provider is chosen', () => {
    expect(draftOf(null).result.current.isLoading).toBe(false);
  });
});
