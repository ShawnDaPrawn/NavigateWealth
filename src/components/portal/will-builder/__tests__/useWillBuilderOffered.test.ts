/**
 * Run: npx vitest run src/components/portal/will-builder/__tests__/useWillBuilderOffered.test.ts
 */
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const status = vi.fn();
vi.mock('../../../../utils/wills/willsApi', () => ({
  willsApi: { status: () => status() },
}));

import { useWillBuilderOffered } from '../useWillBuilderOffered';

afterEach(() => vi.clearAllMocks());

describe('useWillBuilderOffered', () => {
  it('offers the builder to a client once the setting is on', async () => {
    status.mockResolvedValue({ enabled: true });
    const { result } = renderHook(() => useWillBuilderOffered('client'));
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('does not offer it to a client while the setting is off', async () => {
    status.mockResolvedValue({ enabled: false });
    const { result } = renderHook(() => useWillBuilderOffered('client'));
    await waitFor(() => expect(status).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });

  it('does not offer it when the setting cannot be read', async () => {
    status.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useWillBuilderOffered(undefined));
    await waitFor(() => expect(status).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });

  it.each(['admin', 'super_admin', 'super-admin'])('offers it to an %s without asking', (role) => {
    const { result } = renderHook(() => useWillBuilderOffered(role));
    expect(result.current).toBe(true);
    expect(status).not.toHaveBeenCalled();
  });
});
