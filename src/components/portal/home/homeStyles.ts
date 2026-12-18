/** How each plan status is drawn on the client's Home (design: `Main`). */
import type { Tone } from '../ui/nw';
import type { PlanAreaStatus } from './homePlan';

export const STATUS_TONE: Record<PlanAreaStatus, Tone> = {
  'on-track': 'ok',
  review: 'warn',
  shortfall: 'warn',
  'not-reviewed': 'plain',
};

export const STATUS_FILL: Record<PlanAreaStatus, 'ok' | 'warn' | 'bad' | 'ink'> = {
  'on-track': 'ok',
  review: 'warn',
  shortfall: 'warn',
  'not-reviewed': 'ink',
};
