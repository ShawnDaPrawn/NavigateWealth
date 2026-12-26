/**
 * The fund lookup when the library is bigger than one list (Codex review on
 * #729): a fund a policy holds beyond the first page is fetched by id, never
 * taken for one that is not in the library.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient, renderHook, waitFor } from '@/test/utils';
import type { Fund } from '@/shared/funds/fund';

const list = vi.fn();
const byIds = vi.fn();
vi.mock('@/utils/funds/fundsApi', () => ({
  fundsApi: {
    list: (...args: unknown[]) => list(...args),
    byIds: (...args: unknown[]) => byIds(...args),
  },
}));

import { useFundLookup } from '../useFundLookup';

const ID_A = '00000000-0000-4000-8000-00000000000a';
const ID_Z = '00000000-0000-4000-8000-00000000000f';

function fund(id: string, name: string): Fund {
  return {
    id,
    name,
    manager: null,
    asisaCategory: null,
    isin: null,
    shareClass: null,
    currency: 'ZAR',
    inceptionDate: null,
    mix: { equity: 100, bonds: 0, property: 0, cash: 0, other: 0 },
    offshore: 0,
    annualCost: 1,
    factSheetDate: '2026-09-30',
    factSheetUrl: null,
    returns: { y1: null, y3: null, y5: null, y10: null, si: null },
    factSheetCheck: null,
    archived: false,
    onWebsite: false,
    updatedAt: '2026-12-13T00:00:00Z',
  };
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={makeTestQueryClient()}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  list.mockReset();
  byIds.mockReset().mockResolvedValue({ funds: [fund(ID_Z, 'Zeta Fund')], truncated: false });
});

describe('useFundLookup', () => {
  it('fetches a held fund the truncated list lacks, by id', async () => {
    list.mockResolvedValue({ funds: [fund(ID_A, 'Alpha Fund')], truncated: true });
    const { result } = renderHook(() => useFundLookup([ID_A, ID_Z, null]), { wrapper });
    await waitFor(() => expect(result.current.byId.get(ID_Z)?.name).toBe('Zeta Fund'));
    expect(byIds).toHaveBeenCalledWith([ID_Z]);
    expect(result.current.byId.get(ID_A)?.name).toBe('Alpha Fund');
    expect(result.current.truncated).toBe(true);
    // Only the list's own funds are offered for picking.
    expect(result.current.active.map((f) => f.name)).toEqual(['Alpha Fund']);
  });

  it('asks for nothing more when the list is whole', async () => {
    list.mockResolvedValue({ funds: [fund(ID_A, 'Alpha Fund')], truncated: false });
    const { result } = renderHook(() => useFundLookup([ID_A, ID_Z]), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.byId.has(ID_Z)).toBe(false);
    expect(byIds).not.toHaveBeenCalled();
  });
});
