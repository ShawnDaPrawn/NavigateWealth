/** The plan the Policies page, the area pages and the schedule read. */
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AppUser } from '@/utils/auth/types';

const state = vi.hoisted(() => ({ overview: {} as Record<string, unknown> }));
vi.mock('@/components/admin/modules/client-management', async (original) => ({
  ...(await original<typeof import('@/components/admin/modules/client-management')>()),
  useClientOverviewData: () => state.overview,
}));

import { clientFromUser, useClientPlanAndOverview } from '../useClientPlan';

const read = (over: Record<string, unknown>) => {
  state.overview = {
    fnaStatuses: [],
    gapAnalysis: [],
    fnaResultsMap: {},
    policiesByCategory: {},
    pillars: [],
    retirementCurrentValue: 0,
    investmentCurrentValue: 0,
    profile: null,
    loading: false,
    loadError: null,
    ...over,
  };
  const client = clientFromUser({ id: 'client-1' } as AppUser);
  return renderHook(() => useClientPlanAndOverview(client)).result.current;
};

describe('useClientPlanAndOverview', () => {
  it('gives nothing while the overview is loading', () => {
    expect(read({ loading: true })).toEqual({ plan: null, overview: null });
  });

  it('gives no plan when part of the overview could not be read, not one with no cover', () => {
    const failed = read({ loadError: new Error('offline') });
    expect(failed.plan).toBeNull();
    expect(failed.overview?.loadError).toBeInstanceOf(Error);
  });

  it('gives the plan once everything has loaded', () => {
    expect(read({}).plan).toMatchObject({ lifeCover: 0, state: 'none' });
  });
});
