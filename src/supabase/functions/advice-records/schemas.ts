/**
 * What the browser may send. Lengths are capped so that one record cannot
 * grow without end; nothing in it is required (an empty text is a gap, and a
 * gap never stops a save).
 *
 * @module advice-records/schemas
 */
import { z } from 'npm:zod@4.6.7';
import { DECISIONS } from '../../../shared/advice-records/record.ts';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const short = z.string().max(300);
const long = z.string().max(8000);
const line = z.object({ label: short, value: z.string().max(2000) });
const points = z.array(z.string().max(2000)).max(40);

export const CreateSchema = z
  .object({
    clientId: id,
    secondClientId: id.nullish(),
    topics: z.array(id).max(12),
    notes: long.optional(),
  })
  .refine(({ clientId, secondClientId }) => clientId !== secondClientId, {
    message: 'The two clients must be different people',
  });

const TopicSchema = z.object({
  id,
  /** Only its id is read: the wording comes from the stored record or the library. */
  contract: z.object({ id }),
  answers: z.record(z.string().max(64), z.string().max(4000)),
  need: long,
  recommendation: long,
  terms: z.array(line).max(30),
  reasons: points,
  options: z
    .array(
      z.object({
        name: short,
        detail: z.string().max(2000),
        cost: short,
        outcome: z.string().max(2000),
      }),
    )
    .max(20),
  comparison: z
    .array(
      z.object({ feature: short, current: z.string().max(2000), proposed: z.string().max(2000) }),
    )
    .max(40),
  risks: points,
  costs: z.array(z.object({ item: short, amount: z.string().max(1000) })).max(30),
});

export const ContentSchema = z.object({
  /** Who the clients are is the server's to say; only their situation is the adviser's. */
  people: z.array(z.object({ facts: z.array(line).max(40) })).max(2),
  adviser: z.object({ userId: id }),
  overview: z.object({
    request: long,
    summary: long,
    circumstances: long,
    objectives: points,
    riskProfile: long,
    limits: long,
    nextSteps: points,
  }),
  topics: z.array(TopicSchema).max(12),
  decision: z.object({ kind: z.enum(DECISIONS), note: long }),
  notes: long,
  /** Those the adviser has not ticked off. Left out: all of them still stand. */
  toCheck: z
    .array(z.object({ topicId: z.string().max(80).nullable(), figure: short }))
    .max(200)
    .optional(),
});

export const SaveSchema = z.object({
  revision: z.number().int().min(0),
  content: ContentSchema,
});

export const FinishSchema = z.object({ revision: z.number().int().min(0) });

export const WriteSchema = z.object({
  /** Topic ids and `overview`. Left out: everything that is not complete. */
  parts: z.array(z.string().max(80)).max(13).optional(),
  /** Replace the text of those parts. The adviser's answers stay. */
  again: z.boolean().optional(),
});

export type SentContent = z.infer<typeof ContentSchema>;
