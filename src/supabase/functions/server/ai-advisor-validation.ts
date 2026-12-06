/**
 * Request schemas for the client-facing Ask Vasco routes (ai-advisor.ts).
 */

import { z } from 'npm:zod@4.6.5';
import { ADVISER_NOTE_MAX } from '../../../shared/vasco-adviser-request.ts';

/**
 * POST /adviser-requests. The answer is sent whole so the server can find its
 * own stored copy; 100,000 characters is far above any answer Vasco writes and
 * well below what a request body may carry.
 */
export const AdviserRequestSchema = z.object({
  sessionId: z.string().trim().min(1, 'A chat is required').max(200),
  answer: z.string().min(1, 'An answer is required').max(100_000),
  note: z.string().trim().max(ADVISER_NOTE_MAX, 'That note is too long').nullable().optional(),
});
