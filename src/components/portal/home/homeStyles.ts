/** Shared classes for the cards on the client's Home. */
import type { PlanAreaStatus } from './homePlan';

export const CARD = 'rounded-lg border border-gray-200 bg-white p-5 sm:p-6 min-w-0';
export const CARD_TITLE = 'text-base font-semibold text-gray-900';

export const STATUS_CHIP: Record<PlanAreaStatus, string> = {
  'on-track': 'bg-green-50 text-green-800 border-green-200',
  review: 'bg-amber-50 text-amber-800 border-amber-200',
  shortfall: 'bg-red-50 text-red-700 border-red-200',
  'not-reviewed': 'bg-gray-50 text-gray-600 border-gray-200',
};
