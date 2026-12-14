import { z } from 'npm:zod@4.6.5';

// Shared by the manual, work brief and progress log. These checks catch common
// pastes. The person assigning work must still remove client information.
const sensitive =
  /\b(?:password|passcode|otp|pin|username|secret|api[ _-]?key)\s*[:=]\s*\S|\b(?:nwvc_|sk-|sb_secret_|eyJ)[\w.-]{12,}|\b\d{10,16}\b|[^\s@]{1,64}@[^\s@.]+\.[^\s@]+|https?:\/\/[^/\s]+@/i;
export const field = (size: number) =>
  z
    .string()
    .trim()
    .max(size)
    .refine((s) => !sensitive.test(s), 'Remove login details, codes and personal data.');
export const runNote = field(4000).min(1);
const reference = { runId: z.uuid(), revision: z.number().int().positive().max(100) };
export const agentUpdate = z.strictObject({
  ...reference,
  action: z.enum(['claim', 'progress', 'block', 'submit']),
  note: runNote,
  dryRun: z.boolean().default(false),
});
export const runChange = z.union([
  z
    .strictObject({
      action: z.literal('start'),
      linkId: z.uuid(),
      updatedAt: z.string().min(1).max(80),
      agentId: z.uuid().nullable(),
      brief: field(1200).min(1),
      autoComplete: z.boolean(),
    })
    .refine((change) => !change.agentId || !change.autoComplete, 'External work needs review.'),
  z.strictObject({ ...reference, action: z.enum(['approve', 'cancel']) }),
]);
