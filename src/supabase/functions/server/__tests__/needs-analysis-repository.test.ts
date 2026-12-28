/**
 * needs-analysis-repository.ts — which analyses the practice has published
 * for a client, read from where each planning area keeps them.
 *
 * The keys are the ones `GET /fna/batch-status/client/:id` reads, which is
 * what the adviser's overview shows.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { kvStore } from './helpers/contract-harness.ts';
import {
  NEEDS_ANALYSIS_AREAS,
  latestPublished,
  readNeedsAnalyses,
} from '../repositories/needs-analysis-repository.ts';

const CLIENT = 'c1';

beforeEach(() => {
  kvStore.clear();
});

describe('readNeedsAnalyses', () => {
  it('answers every area, empty when nothing is saved', async () => {
    const analyses = await readNeedsAnalyses(CLIENT);
    expect(Object.keys(analyses)).toEqual([...NEEDS_ANALYSIS_AREAS]);
    for (const area of NEEDS_ANALYSIS_AREAS) {
      expect(analyses[area]).toEqual({ area, published: null, saved: 0 });
    }
  });

  it('reads risk and retirement through the published pointer and counts the id list', async () => {
    kvStore.set(`risk_planning_fna:${CLIENT}:list`, ['r1', 'r2', 'r3']);
    kvStore.set(`risk_planning_fna:${CLIENT}:latest`, { id: 'r2', status: 'published' });
    kvStore.set(`retirement_fna:${CLIENT}:list`, ['t1']);

    const analyses = await readNeedsAnalyses(CLIENT);
    expect(analyses.risk).toMatchObject({ saved: 3, published: { id: 'r2' } });
    expect(analyses.retirement).toEqual({ area: 'retirement', saved: 1, published: null });
  });

  it('does not trust a pointer that is not published', async () => {
    kvStore.set(`risk_planning_fna:${CLIENT}:latest`, { id: 'r1', status: 'archived' });
    expect((await readNeedsAnalyses(CLIENT)).risk.published).toBeNull();
  });

  it('reads both medical layouts', async () => {
    kvStore.set(`medical-fna:client:${CLIENT}:old`, {
      id: 'old',
      status: 'published',
      publishedAt: '2025-01-01',
    });
    kvStore.set(`medical-fna:client_${CLIENT}_v2`, {
      id: 'new',
      status: 'published',
      publishedAt: '2026-01-01',
    });
    const { medical } = await readNeedsAnalyses(CLIENT);
    expect(medical).toMatchObject({ saved: 2, published: { id: 'new' } });
  });

  it('leaves the stand-ins out that a medical analysis was once stored on', async () => {
    // Both sets of answers are in every medical analysis made before December 2026.
    const standIns = {
      clientAge: 35,
      maritalStatus: 'Single',
      dependants: [],
      totalMonthlyExpenses: 0,
      healthNeeds: { expectedGPVisitsPerYear: 4 },
      currentPlan: { planType: 'comprehensive', hospitalBenefitLevel: 200 },
      preferences: { maxTolerablePremium: 5000 },
    };
    const entered = { currentAge: 58, spousePartner: true, childrenCount: 2, netMonthlyIncome: 0 };
    const published = { status: 'published', publishedAt: '2026-01-01' };
    kvStore.set(`medical-fna:client_${CLIENT}_v1`, {
      ...published,
      results: { hospitalCover: '100%' },
      inputs: { ...standIns, ...entered },
    });
    expect((await readNeedsAnalyses(CLIENT)).medical.published).toEqual({
      ...published,
      results: { hospitalCover: '100%' },
      inputs: entered,
    });

    // An older analysis has its answers under those names, and nowhere else.
    kvStore.set(`medical-fna:client:old:v1`, { ...published, inputs: standIns });
    expect((await readNeedsAnalyses('old')).medical.published?.inputs).toEqual(standIns);
  });

  it('reads only this client, not one whose id starts the same', async () => {
    kvStore.set(`investment-ina:client:${CLIENT}0:x`, { id: 'x', status: 'published' });
    kvStore.set(`medical-fna:client_${CLIENT}0_v1`, { id: 'y', status: 'published' });
    kvStore.set(`tax-planning-fna:client:${CLIENT}:t`, { id: 't', status: 'published' });
    const analyses = await readNeedsAnalyses(CLIENT);
    expect(analyses.investment.saved).toBe(0);
    expect(analyses.medical.saved).toBe(0);
    expect(analyses.tax.published).toMatchObject({ id: 't' });
  });

  it('counts a draft but never returns it', async () => {
    kvStore.set(`estate-planning-fna:client:${CLIENT}:d`, { id: 'd', status: 'draft' });
    expect((await readNeedsAnalyses(CLIENT)).estate).toEqual({
      area: 'estate',
      saved: 1,
      published: null,
    });
  });
});

describe('latestPublished', () => {
  it('takes the newest publish date, then the highest version', () => {
    expect(
      latestPublished([
        { id: 'a', status: 'published', publishedAt: '2026-01-01', version: 1 },
        { id: 'b', status: 'published', publishedAt: '2026-03-01', version: 1 },
        { id: 'c', status: 'draft', publishedAt: '2026-09-01', version: 9 },
      ]),
    ).toMatchObject({ id: 'b' });
    expect(
      latestPublished([
        { id: 'a', status: 'published', version: 1 },
        { id: 'b', status: 'published', version: 2 },
      ]),
    ).toMatchObject({ id: 'b' });
  });

  it('ignores anything that is not a record', () => {
    expect(latestPublished([null, 'x', ['published'], 3])).toBeNull();
  });
});
