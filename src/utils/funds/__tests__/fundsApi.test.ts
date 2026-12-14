/**
 * fundsApi.byIds keeps each request within the funds function's id limit
 * (LIBRARY_IDS_LIMIT, 100; Codex review on #738): more ids go in batches and
 * the answers are merged, so a large group still resolves every fund.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api/client', () => ({
  api: { getAccessToken: () => Promise.resolve('token') },
}));

import { fundsApi } from '../fundsApi';

const fetchMock = vi.fn();

function idFor(n: number) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

beforeEach(() => {
  fetchMock.mockReset().mockImplementation((url: string) => {
    const ids = new URL(url).searchParams.get('ids')!.split(',');
    const funds = ids.map((id) => ({ id, name: `Fund ${id.slice(-3)}` }));
    return Promise.resolve(new Response(JSON.stringify({ funds, truncated: false })));
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fundsApi.byIds', () => {
  it('asks once for up to 100 ids', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => idFor(i));
    const result = await fundsApi.byIds(ids);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.funds).toHaveLength(100);
  });

  it('splits more than 100 ids into batches and merges the funds', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => idFor(i));
    const result = await fundsApi.byIds(ids);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [url] of fetchMock.mock.calls as [string][]) {
      expect(new URL(url).searchParams.get('ids')!.split(',').length).toBeLessThanOrEqual(100);
    }
    expect(result.funds.map((fund) => fund.id)).toEqual(ids);
    expect(result.truncated).toBe(false);
  });
});
