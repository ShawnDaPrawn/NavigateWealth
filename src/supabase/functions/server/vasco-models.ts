import type { VascoSurface, VascoModelChoice } from './vasco-engine.ts';

/**
 * Newest first. The account is asked which of these it serves and the first
 * match is used, so a name it cannot serve costs nothing. "Sol" is the
 * everyday tier of each generation: strong reasoning at a price that suits a
 * chat answered many times a day.
 */
const MODEL_RANKING = [
  'gpt-6.2-sol',
  'gpt-6.1-sol',
  'gpt-6-sol',
  'gpt-5.6-sol',
  'gpt-5.5',
  'gpt-5.4',
  'gpt-5.2',
  'gpt-5.1',
  'gpt-5',
  'gpt-4.1',
] as const;

export const SURFACE_MODEL: Record<VascoSurface, VascoModelChoice> = {
  public: { preferences: MODEL_RANKING, envVar: 'OPENAI_VASCO_PUBLIC_MODEL', effort: 'low' },
  portal: { preferences: MODEL_RANKING, envVar: 'OPENAI_VASCO_PORTAL_MODEL', effort: 'low' },
  // Team questions chain lookups (find the client, read the record, compare
  // with the book), which is where thinking a little longer pays for itself.
  team: { preferences: MODEL_RANKING, envVar: 'OPENAI_VASCO_TEAM_MODEL', effort: 'medium' },
};
