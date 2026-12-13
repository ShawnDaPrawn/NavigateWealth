/**
 * The admin's reading and changing of the will builder's setting.
 *
 * Run: npx vitest run src/components/admin/modules/ai-management/hooks/__tests__/useWillBuilderSetting.test.tsx
 */
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const setting = vi.fn();
const saveSetting = vi.fn();
vi.mock('../../../../../../utils/wills/willsApi', () => ({
  willsApi: {
    setting: () => setting(),
    saveSetting: (enabled: boolean) => saveSetting(enabled),
  },
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { aiManagementKeys } from '../queryKeys';
import { useSetWillBuilder, useWillBuilderSetting } from '../useWillBuilderSetting';

const OFF = { enabled: false, updatedAt: null, updatedBy: null };
const ON = { enabled: true, updatedAt: '2026-12-13T08:00:00.000Z', updatedBy: 'admin-1' };

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

const fresh = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

afterEach(() => vi.clearAllMocks());

describe('useWillBuilderSetting', () => {
  it('reads the setting', async () => {
    setting.mockResolvedValue(OFF);
    const { result } = renderHook(() => useWillBuilderSetting(), { wrapper: wrapper(fresh()) });
    await waitFor(() => expect(result.current.data).toEqual(OFF));
  });
});

describe('useSetWillBuilder', () => {
  it('sends the change and keeps what the server answered', async () => {
    const client = fresh();
    client.setQueryData(aiManagementKeys.willBuilder(), OFF);
    saveSetting.mockResolvedValue(ON);
    const { result } = renderHook(() => useSetWillBuilder(), { wrapper: wrapper(client) });

    await act(() => result.current.mutateAsync(true));

    expect(saveSetting).toHaveBeenCalledWith(true);
    expect(client.getQueryData(aiManagementKeys.willBuilder())).toEqual(ON);
    expect(toast.success).toHaveBeenCalledWith('The will builder is on for clients');
  });

  it('says so when switching it off', async () => {
    saveSetting.mockResolvedValue(OFF);
    const { result } = renderHook(() => useSetWillBuilder(), { wrapper: wrapper(fresh()) });
    await act(() => result.current.mutateAsync(false));
    expect(toast.success).toHaveBeenCalledWith('The will builder is off for clients');
  });

  it('leaves the setting as it was when the change is refused', async () => {
    const client = fresh();
    client.setQueryData(aiManagementKeys.willBuilder(), OFF);
    saveSetting.mockRejectedValue(new Error('Forbidden'));
    const { result } = renderHook(() => useSetWillBuilder(), { wrapper: wrapper(client) });

    await act(() => result.current.mutateAsync(true).catch(() => undefined));

    expect(client.getQueryData(aiManagementKeys.willBuilder())).toEqual(OFF);
    expect(toast.error).toHaveBeenCalledWith(
      'The will builder could not be changed. It is as it was.',
    );
  });
});
