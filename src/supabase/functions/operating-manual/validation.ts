import { z } from 'npm:zod@4.6.5';

export const list = z
  .object({
    q: z.string().trim().max(120).default(''),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
  })
  .strict();

// The manual is plain text, shared with staff and potentially assistants. Reject common
// accidental pastes in drafts too. Review by the publisher remains necessary.
const sensitive =
  /\b(?:password|passcode|otp|pin|username|secret|api[ _-]?key)\s*[:=]\s*\S|\b(?:nwvc_|sk-|sb_secret_|eyJ)[\w.-]{12,}|\b\d{10,16}\b|[^\s@]{1,64}@[^\s@.]+\.[^\s@]+|https?:\/\/[^/\s]+@/i;
const field = (size: number) =>
  z
    .string()
    .trim()
    .max(size)
    .refine((s) => !sensitive.test(s), 'Remove login details, codes and personal data.');

export const write = z
  .object({
    id: z.uuid().nullable(),
    version: z.number().int().min(0).max(2147483646),
    state: z.enum(['draft', 'published', 'suspended']),
    skill: z
      .object({
        title: field(140).min(1),
        category: field(80),
        whenToUse: field(600),
        requirements: field(1500),
        steps: z.array(field(500).min(1)).max(30),
        stopWhen: field(1000),
        completion: field(1000),
        serviceId: z
          .string()
          .regex(/^[a-zA-Z0-9_-]{1,60}$/)
          .nullable(),
        agentIds: z.array(z.uuid()).max(100),
        vasco: z.boolean(),
      })
      .strict(),
  })
  .strict()
  .refine((v) => (v.id === null) === (v.version === 0), 'Invalid revision');

// Changing an existing assignment requires an explicit unlink of that exact link.
export const changeTaskSkill = z.union([
  z.strictObject({
    createdAt: z.string().min(1).max(80),
    expectedId: z.null(),
    skillId: z.uuid(),
    version: z.number().int().positive().max(2147483647),
    createChecklist: z.boolean(),
  }),
  z.strictObject({
    createdAt: z.string().min(1).max(80),
    expectedId: z.uuid(),
    skillId: z.null(),
    version: z.null(),
    createChecklist: z.literal(false),
  }),
]);
