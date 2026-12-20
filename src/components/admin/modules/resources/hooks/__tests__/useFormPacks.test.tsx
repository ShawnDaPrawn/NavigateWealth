/**
 * The packs as the forms page lists them. Making, changing or deleting a pack changes
 * the list at once, in name order, without reading the packs again; a pack
 * refused by the server leaves the list as it was.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFormPacks } from '../useFormPacks';

const api = vi.hoisted(() => ({
  formPacksApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('@/components/admin/modules/resources/api', () => api);

const pack = (id: string, name: string) => ({
  id,
  name,
  formIds: ['form-1', 'up-1'],
  createdAt: '2026-12-20T08:00:00Z',
  updatedAt: '2026-12-20T08:00:00Z',
});

function renderPacks() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useFormPacks(), { wrapper });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.formPacksApi.list.mockResolvedValue({
    packs: [pack('p-1', 'Annual review'), pack('p-3', 'Retirement')],
    truncated: false,
  });
});

describe('useFormPacks', () => {
  it('adds a new pack in name order, without reading the packs again', async () => {
    api.formPacksApi.create.mockResolvedValue(pack('p-2', 'New business Allan Gray'));
    const { result } = renderPacks();
    await waitFor(() => expect(result.current.packs).toHaveLength(2));

    await act(async () => {
      await result.current.create('New business Allan Gray', ['form-1', 'up-1']);
    });

    expect(api.formPacksApi.create).toHaveBeenCalledWith('New business Allan Gray', [
      'form-1',
      'up-1',
    ]);
    await waitFor(() =>
      expect(result.current.packs.map((p) => p.name)).toEqual([
        'Annual review',
        'New business Allan Gray',
        'Retirement',
      ]),
    );
    expect(api.formPacksApi.list).toHaveBeenCalledTimes(1);
  });

  it('puts a changed pack in its new place by name, without reading the packs again', async () => {
    api.formPacksApi.update.mockResolvedValue({
      ...pack('p-1', 'Zero-based budget'),
      formIds: ['up-1', 'form-2'],
    });
    const { result } = renderPacks();
    await waitFor(() => expect(result.current.packs).toHaveLength(2));

    await act(async () => {
      await result.current.update('p-1', 'Zero-based budget', ['up-1', 'form-2']);
    });

    expect(api.formPacksApi.update).toHaveBeenCalledWith('p-1', 'Zero-based budget', [
      'up-1',
      'form-2',
    ]);
    await waitFor(() =>
      expect(result.current.packs.map((p) => [p.id, p.name])).toEqual([
        ['p-3', 'Retirement'],
        ['p-1', 'Zero-based budget'],
      ]),
    );
    expect(result.current.packs[1].formIds).toEqual(['up-1', 'form-2']);
    expect(api.formPacksApi.list).toHaveBeenCalledTimes(1);
  });

  it('takes a deleted pack off the list', async () => {
    api.formPacksApi.remove.mockResolvedValue(undefined);
    const { result } = renderPacks();
    await waitFor(() => expect(result.current.packs).toHaveLength(2));

    await act(async () => {
      await result.current.remove('p-1');
    });

    expect(api.formPacksApi.remove).toHaveBeenCalledWith('p-1');
    await waitFor(() => expect(result.current.packs.map((p) => p.id)).toEqual(['p-3']));
    expect(api.formPacksApi.list).toHaveBeenCalledTimes(1);
  });

  it('leaves the list as it was when the server refuses the pack', async () => {
    api.formPacksApi.create.mockRejectedValue(
      new Error('A pack called “Retirement” already exists.'),
    );
    const { result } = renderPacks();
    await waitFor(() => expect(result.current.packs).toHaveLength(2));

    await expect(result.current.create('Retirement', ['a', 'b'])).rejects.toThrow('already exists');
    expect(result.current.packs.map((p) => p.id)).toEqual(['p-1', 'p-3']);
  });

  it('keeps whether the server stopped short of every pack, through a change', async () => {
    api.formPacksApi.list.mockResolvedValue({
      packs: [pack('p-1', 'Annual review')],
      truncated: true,
    });
    api.formPacksApi.remove.mockResolvedValue(undefined);
    const { result } = renderPacks();
    await waitFor(() => expect(result.current.truncated).toBe(true));
    await act(async () => {
      await result.current.remove('p-1');
    });
    await waitFor(() => expect(result.current.packs).toEqual([]));
    expect(result.current.truncated).toBe(true);
  });

  it('says why the packs could not load', async () => {
    api.formPacksApi.list.mockRejectedValue(new Error('Server down'));
    const { result } = renderPacks();
    await waitFor(() => expect(result.current.error).toBe('Server down'));
    expect(result.current.packs).toEqual([]);
  });
});
