/**
 * What the browser may send. Lengths are capped so that one record cannot
 * grow without end; nothing in it is required (an empty text is a gap, and a
 * gap never stops a save).
 *
 * @module advice-records/schemas
 */
import { z } from 'npm:zod@4.6.7';
import { DECISIONS, TEXT_LENGTH } from '../../../shared/advice-records/record.ts';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const short = z.string().max(300);
const long = z.string().max(TEXT_LENGTH.long);
const text = z.string().max(TEXT_LENGTH.line);
const line = z.object({ label: short, value: text });
/** More than anybody fills in, because a save with too many is refused whole. */
const ROWS = 200;
const points = z.array(text).max(ROWS);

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
  answers: z.record(z.string().max(64), z.string().max(TEXT_LENGTH.answer)),
  need: long,
  recommendation: long,
  terms: z.array(line).max(ROWS),
  reasons: points,
  options: z.array(z.object({ name: short, detail: text, cost: short, outcome: text })).max(ROWS),
  comparison: z.array(z.object({ feature: short, current: text, proposed: text })).max(ROWS),
  risks: points,
  costs: z.array(z.object({ item: short, amount: z.string().max(1000) })).max(ROWS),
});

export const ContentSchema = z.object({
  /** Who the clients are is the server's to say; only their situation is the adviser's. */
  people: z.array(z.object({ facts: z.array(line).max(ROWS) })).max(2),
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

export const SentSchema = z.object({ envelopeId: z.string().uuid() });

export const WriteSchema = z.object({
  /** Topic ids and `overview`. Left out: everything that is not complete. */
  parts: z.array(z.string().max(80)).max(13).optional(),
  /** Replace the text of those parts. The adviser's answers stay. */
  again: z.boolean().optional(),
});

export type SentContent = z.infer<typeof ContentSchema>;
