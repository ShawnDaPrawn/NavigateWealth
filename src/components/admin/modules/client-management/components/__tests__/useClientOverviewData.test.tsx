/**
 * The overview's own reading of a client's needs analyses and policies: every
 * screen and document that measures cover against a need takes both from here.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { makeTestQueryClient } from '@/test/utils';
import type { Client } from '../../types';

const answers = vi.hoisted(() => ({
  analysis: {} as Record<string, unknown>,
  /** Set to hold back the needs analyses, or to refuse them. */
  analyses: null as (() => Promise<unknown>) | null,
}));

vi.mock('@/utils/api/client', async (original) => ({
  ...(await original<typeof import('@/utils/api/client')>()),
  api: {
    get: vi.fn(async (path: string) => {
      if (path.startsWith('/fna/batch-status/')) {
        return answers.analyses?.() ?? { success: true, data: [answers.analysis] };
      }
      if (path.startsWith('/integrations/policies')) {
        return {
          policies: [
            {
              id: 'policy-1',
              categoryId: 'risk_planning',
              providerName: 'Made-up Life',
              data: { rp_2: '2000000' },
              createdAt: '2026-09-20T08:00:00.000Z',
              updatedAt: '2026-09-20T08:00:00.000Z',
            },
          ],
        };
      }
      if (path === '/integrations/schemas/batch') {
        const fields = [{ id: 'rp_2', keyId: 'risk_life_cover', name: 'Life Cover' }];
        return { schemas: { risk_planning: { fields } } };
      }
      return { success: true, data: {}, logs: [] };
    }),
  },
}));

import { useClientOverviewData } from '../clientOverview/useClientOverviewData';

const analysis = (status: string) => ({
  key: 'risk',
  status,
  data: {
    publishedAt: '2026-09-03T10:00:00.000Z',
    finalNeeds: [
      {
        riskType: 'life',
        label: 'Life Cover',
        grossNeed: 6_000_000,
        existingCoverPersonal: 0,
        existingCoverTotal: 0,
        netShortfall: 6_000_000,
        finalRecommendedCover: 6_000_000,
      },
    ],
  },
});

function open(status: string) {
  answers.analysis = analysis(status);
  const client = { id: `client-${status}`, createdAt: '2026-01-05T08:00:00.000Z' } as Client;
  const queries = makeTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queries}>{children}</QueryClientProvider>
  );
  return renderHook(() => useClientOverviewData(client, 'client'), { wrapper });
}

async function overviewWith(status: string) {
  const { result } = open(status);
  await waitFor(() => {
    expect(result.current.policiesByCategory.risk?.[0].data.risk_life_cover).toBe('2000000');
    expect(result.current.fnaStatuses.find((s) => s.key === 'risk')?.status).toBe(status);
  });
  return result.current;
}

afterEach(() => {
  vi.clearAllMocks();
  answers.analyses = null;
});

it('counts the cover a client took out after the analysis, everywhere it is measured', async () => {
  const overview = await overviewWith('published');
  expect(overview.gapAnalysis.find((g) => g.label === 'Life Cover')).toMatchObject({
    status: 'gap',
    current: expect.stringMatching(/^R\s2\s000\s000$/),
    detail: expect.stringMatching(/R\s4\s000\s000/),
  });
  expect(overview.fnaResultsMap.risk?.finalNeeds).toMatchObject([
    { coverSince: 2_000_000, netShortfall: 4_000_000, grossNeed: 6_000_000 },
  ]);
});

it.each(['draft', 'client_draft', 'submitted'])(
  'measures nothing against an analysis that is only a %s',
  async (status) => {
    const overview = await overviewWith(status);
    expect(overview.fnaResultsMap.risk).toBeNull();
    expect(overview.gapAnalysis).toEqual([]);
  },
);

it('is loading until the needs analyses have come, and then says who has been reviewed', async () => {
  // The pages drew "Not reviewed yet" for a reviewed client in the meantime.
  const late = Promise.withResolvers<unknown>();
  answers.analyses = () => late.promise;
  const { result } = open('published');
  await waitFor(() => expect(result.current.policiesByCategory.risk).toHaveLength(1));
  await waitFor(() => expect(result.current.profile).toBeTruthy());
  expect(result.current.loading).toBe(true);

  late.resolve({ success: true, data: [answers.analysis] });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.fnaStatuses.find((s) => s.key === 'risk')?.status).toBe('published');
  expect(result.current.loadError).toBeNull();
});

it('has a load error when the needs analyses cannot be read', async () => {
  answers.analyses = () => Promise.reject(new Error('Not found'));
  const { result } = open('published');
  await waitFor(() => expect(result.current.loadError).toBeInstanceOf(Error));
  expect(result.current.loading).toBe(false);
});

it('keeps the figures it has when only a later refresh fails', async () => {
  const { result } = open('published');
  await waitFor(() => expect(result.current.loading).toBe(false));
  answers.analyses = () => Promise.reject(new Error('Not found'));
  act(() => result.current.refreshAll());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.loadError).toBeNull();
  expect(result.current.gapAnalysis).not.toEqual([]);
});
