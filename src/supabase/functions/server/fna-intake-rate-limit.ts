/**
 * Per-user rate limiting for FNA intake mutations.
 */

import { intakeRateLimited } from './fna-intake-errors.ts';
import { fullHourlyLimit } from './repositories/request-limits.ts';

const DRAFT_LIMIT = 60;
const SUBMIT_LIMIT = 5;

async function checkLimit(id: string, most: number): Promise<void> {
  if (await fullHourlyLimit([{ id, most }])) throw intakeRateLimited();
}

export async function assertIntakeDraftRateLimit(userId: string): Promise<void> {
  await checkLimit(`fna-intake:draft:${userId}`, DRAFT_LIMIT);
}

export async function assertIntakeSubmitRateLimit(userId: string): Promise<void> {
  await checkLimit(`fna-intake:submit:${userId}`, SUBMIT_LIMIT);
}
