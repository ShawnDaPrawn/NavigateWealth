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
const NO_FIELDS: typeof FIELDS = [];

function draftOf(providerId: string | null) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook((id: string | null) => useMappingDraft(id, 'retirement_pre', FIELDS), {
    wrapper,
    initialProps: providerId,
  });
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

  it('counts a save for the mapping it was sent for, not for the one open by then', async () => {
    const stored = (columnName: string) => ({
      fieldBindings: [{ targetFieldId: 'value', columnName }],
    });
    let answerForBeta = (_mapping: ReturnType<typeof stored>) => {};
    api.fetchIntegrationConfig.mockImplementation((providerId: string) =>
      providerId === 'alpha'
        ? Promise.resolve(stored('Market value'))
        : new Promise((resolve) => (answerForBeta = resolve)),
    );
    const { result, rerender } = draftOf('alpha');
    await waitFor(() => expect(result.current.bindings).toHaveLength(1));
    act(() => result.current.updateBinding('value', { columnName: 'Closing value' }));
    const saved = result.current.beginSave();

    // Beta is chosen before the server has answered for alpha.
    rerender('beta');
    act(() => saved());
    await act(async () => answerForBeta(stored('Fund total')));
    await waitFor(() =>
      expect(result.current.bindings[0]).toMatchObject({ columnName: 'Fund total' }),
    );
  });

  it('is loading until the mapping it shows is the one that was opened', async () => {
    const stored: Record<string, string> = { alpha: 'Market value', beta: 'Fund total' };
    api.fetchIntegrationConfig.mockImplementation(async (providerId: string) => ({
      fieldBindings: [{ targetFieldId: 'value', columnName: stored[providerId] }],
    }));
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    // What the page is given each time it is drawn, not only at the end.
    const drawn: { providerId: string; columnName: string | undefined }[] = [];
    const { result, rerender } = renderHook(
      (providerId: string) => {
        const draft = useMappingDraft(providerId, 'retirement_pre', FIELDS);
        if (!draft.isLoading) {
          drawn.push({ providerId, columnName: draft.bindings[0]?.columnName });
        }
        return draft;
      },
      { wrapper, initialProps: 'alpha' },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    rerender('beta');
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    // Already fetched, so its answer is there at once.
    rerender('alpha');
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(new Set(drawn.map(({ providerId }) => providerId))).toEqual(new Set(['alpha', 'beta']));
    for (const { providerId, columnName } of drawn) expect(columnName).toBe(stored[providerId]);
  });

  it('is loading until the mapping is matched to fields that arrived after it', async () => {
    // An older mapping, stored by column name: only the fields give it a shape.
    api.fetchIntegrationConfig.mockResolvedValue({ fieldMapping: { 'Market value': 'value' } });
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const drawn: (string | undefined)[] = [];
    const { result, rerender } = renderHook(
      (fields: typeof FIELDS) => {
        const draft = useMappingDraft('alpha', 'retirement_pre', fields);
        if (fields.length > 0 && !draft.isLoading) drawn.push(draft.bindings[0]?.columnName);
        return draft;
      },
      { wrapper, initialProps: NO_FIELDS },
    );
    // A product without fields has nothing to wait for.
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    rerender(FIELDS);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(new Set(drawn)).toEqual(new Set(['Market value']));
  });
});
