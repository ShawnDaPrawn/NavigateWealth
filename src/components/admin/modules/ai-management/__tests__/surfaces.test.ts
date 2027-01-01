// @vitest-environment jsdom
/**
 * The Overview reads where Vasco works from the server, so it describes the
 * access each place really has rather than a copy kept in the browser.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const mockGet = vi.fn();
vi.mock('../../../../../utils/api/client', () => ({
  api: { get: (...args: unknown[]) => mockGet(...args) },
}));

const mockUseQuery = vi.fn();
vi.mock('@tanstack/react-query', () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
  useMutation: vi.fn(() => ({})),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { surfacesApi } from '../api';
import { useVascoSurfaces } from '../hooks';
import { ENDPOINTS, PROMPT_AGENTS, QUERY_STALE_TIME } from '../constants';
import { getDefaultPrompt } from '../defaultPrompts';
import { VASCO_HOUSE_SEED, VASCO_SURFACE_IDS } from '../../../../../shared/vasco-libraries';

beforeEach(() => {
  vi.clearAllMocks();
  mockUseQuery.mockReturnValue({});
});

describe('surfacesApi', () => {
  it('reads the overview from the surfaces endpoint', async () => {
    const overview = {
      configured: true,
      surfaces: [],
      libraries: { general: 0, advanced: 0, team: 0 },
    };
    mockGet.mockResolvedValueOnce(overview);
    await expect(surfacesApi.getOverview()).resolves.toBe(overview);
    expect(mockGet).toHaveBeenCalledWith(ENDPOINTS.SURFACES);
    expect(ENDPOINTS.SURFACES).toBe('/ai-management/surfaces');
  });

  it('lets a failure through, so the Overview can offer a retry', async () => {
    mockGet.mockRejectedValueOnce(new Error('Request failed (500)'));
    await expect(surfacesApi.getOverview()).rejects.toThrow('Request failed (500)');
  });
});

describe('useVascoSurfaces', () => {
  it('queries the overview under its own key', async () => {
    renderHook(() => useVascoSurfaces());
    const options = mockUseQuery.mock.calls[0][0];
    expect(options.queryKey).toEqual(['ai-management', 'surfaces']);
    expect(options.staleTime).toBe(QUERY_STALE_TIME);

    mockGet.mockResolvedValueOnce({ configured: false });
    await expect(options.queryFn()).resolves.toEqual({ configured: false });
  });
});

describe('house instructions', () => {
  it('are offered for exactly the three places Vasco works, under the ids the server reads', () => {
    expect(PROMPT_AGENTS.map((agent) => [agent.id, agent.context])).toEqual([
      [VASCO_SURFACE_IDS.public, 'public'],
      [VASCO_SURFACE_IDS.portal, 'authenticated'],
      [VASCO_SURFACE_IDS.team, 'admin'],
    ]);
  });

  it('reset to the same text the server seeds for the portal and the team', () => {
    expect(getDefaultPrompt('vasco-authenticated', 'authenticated')).toBe(VASCO_HOUSE_SEED.portal);
    expect(getDefaultPrompt('advice-engine', 'admin')).toBe(VASCO_HOUSE_SEED.team);
  });

  it('every place has a default to reset to', () => {
    for (const agent of PROMPT_AGENTS) {
      expect(getDefaultPrompt(agent.id, agent.context)).toBeTruthy();
    }
  });
});
