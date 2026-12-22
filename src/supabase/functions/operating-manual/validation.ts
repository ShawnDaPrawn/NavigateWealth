import { procedureFields } from '../server/manual-fields.ts';
import { z } from 'npm:zod@4.6.5';

export const list = z
  .object({
    q: z.string().trim().max(120).default(''),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
  })
  .strict();

export const write = z
  .object({
    id: z.uuid().nullable(),
    version: z.number().int().min(0).max(2147483646),
    state: z.enum(['draft', 'published', 'suspended']),
    skill: z
      .object({
        ...procedureFields,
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

const timestamp = z.string().min(1).max(80);
export const startWork = z.strictObject({ createdAt: timestamp, updatedAt: timestamp });

// Changing an existing assignment requires an explicit unlink of that exact link.
export const changeTaskSkill = z.union([
  z.strictObject({
    createdAt: timestamp,
    expectedId: z.null(),
    skillId: z.uuid(),
    version: z.number().int().positive().max(2147483647),
    createChecklist: z.boolean(),
  }),
  z.strictObject({
    createdAt: timestamp,
    expectedId: z.uuid(),
    skillId: z.null(),
    version: z.null(),
    createChecklist: z.literal(false),
  }),
]);
