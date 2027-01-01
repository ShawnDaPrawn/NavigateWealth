/**
 * Rate limits for form prefill API mutations.
 */

import { intakeRateLimited } from './fna-intake-errors.ts';
import { fullHourlyLimit } from './repositories/request-limits.ts';

const RESOLVE_LIMIT = 120;
const TEMPLATE_UPLOAD_LIMIT = 20;

async function checkLimit(id: string, most: number): Promise<void> {
  if (await fullHourlyLimit([{ id, most }]))
    throw intakeRateLimited('Form prefill rate limit exceeded. Please wait before retrying.');
}

export async function assertPrefillResolveRateLimit(userId: string): Promise<void> {
  await checkLimit(`form-prefill:resolve:${userId}`, RESOLVE_LIMIT);
}

export async function assertTemplateUploadRateLimit(userId: string): Promise<void> {
  await checkLimit(`form-prefill:template-upload:${userId}`, TEMPLATE_UPLOAD_LIMIT);
}
