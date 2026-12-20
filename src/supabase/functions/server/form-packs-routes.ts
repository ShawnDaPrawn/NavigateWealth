/**
 * Form packs: named sets of forms the forms page opens together, to fill from
 * one client and download as one PDF.
 *
 *   GET    /form-packs       admin: every pack, by name
 *   POST   /form-packs       admin: keep the forms ticked as a pack
 *   PATCH  /form-packs/:id   admin: rename a pack, or change its forms
 *   DELETE /form-packs/:id   admin: delete a pack (its forms stay)
 *
 * The practice keeps at most FORM_PACKS_LIMIT packs, as many as one read
 * lists, so the forms page always has every pack and every pack's link works.
 *
 * A pack holds the forms' ids in the order they print. Nothing here checks
 * that a form still exists: the forms page opens the forms still there and
 * says how many are not, and a pack whose form is deleted keeps working.
 */

import { Hono, type Context } from 'npm:hono';
import { z } from 'npm:zod@4.6.5';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { formatZodError } from './shared-validation-utils.ts';
import {
  countFormPacks,
  deleteFormPack,
  FORM_PACKS_LIMIT,
  FormPackNameTaken,
  insertFormPack,
  listFormPacks,
  updateFormPack,
  type FormPackRow,
} from './repositories/form-packs-repository.ts';

const app = new Hono();
const log = createModuleLogger('form-packs');

/** The fewest and most forms a pack holds: one form needs no pack. */
export const MIN_PACK_FORMS = 2;
export const MAX_PACK_FORMS = 40;

/** A pack's name and forms, as made or changed: the whole pack, never a part. */
const PackSchema = z.object({
  name: z.string().trim().min(1).max(120),
  formIds: z
    .array(z.string().trim().min(1).max(200))
    .max(MAX_PACK_FORMS)
    // A form ticked twice prints once.
    .transform((ids) => [...new Set(ids)])
    .refine((ids) => ids.length >= MIN_PACK_FORMS, {
      message: `A pack holds at least ${MIN_PACK_FORMS} forms`,
    }),
});

/** Another pack already has the name, whatever its case. */
function nameTaken(c: Context, name: string) {
  return c.json(
    { error: `A pack called “${name}” already exists. Choose another name.`, code: 'NAME_TAKEN' },
    409,
  );
}

/** A pack as the forms page reads it. */
function toPack(row: FormPackRow) {
  return {
    id: row.id,
    name: row.name,
    formIds: row.form_ids,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** GET /form-packs — every pack, by name, and whether the list stops short. */
app.get(
  '/',
  requireAdmin,
  asyncHandler(async (c) => {
    const { packs, truncated } = await listFormPacks();
    return c.json({ success: true, packs: packs.map(toPack), truncated });
  }),
);

/** POST /form-packs — keep these forms, in this order, under a name. */
app.post(
  '/',
  requireAdmin,
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string;
    const parsed = PackSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
    }
    const { name, formIds } = parsed.data;
    if ((await countFormPacks()) >= FORM_PACKS_LIMIT) {
      return c.json(
        {
          error: `The practice keeps at most ${FORM_PACKS_LIMIT} packs. Delete one no longer used, then save this one.`,
          code: 'TOO_MANY_PACKS',
        },
        409,
      );
    }
    try {
      const row = await insertFormPack({
        name,
        form_ids: formIds,
        created_by: userId,
        updated_by: userId,
      });
      log.info('Form pack made', { formPackId: row.id, forms: formIds.length });
      return c.json({ success: true, pack: toPack(row) }, 201);
    } catch (error) {
      if (error instanceof FormPackNameTaken) return nameTaken(c, name);
      throw error;
    }
  }),
);

/**
 * PATCH /form-packs/:id — the pack's new name and forms, in the order they
 * print. The forms page sends the whole pack, so a form deleted since it was
 * saved leaves the pack here.
 */
app.patch(
  '/:id',
  requireAdmin,
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string;
    const id = c.req.param('id')!;
    const parsed = PackSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
    }
    const { name, formIds } = parsed.data;
    try {
      const row = await updateFormPack(id, { name, form_ids: formIds, updated_by: userId });
      if (!row) return c.json({ error: 'Pack not found' }, 404);
      log.info('Form pack changed', { formPackId: row.id, forms: formIds.length });
      return c.json({ success: true, pack: toPack(row) });
    } catch (error) {
      if (error instanceof FormPackNameTaken) return nameTaken(c, name);
      throw error;
    }
  }),
);

/** DELETE /form-packs/:id — the pack goes; its forms stay on the forms page. */
app.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!(await deleteFormPack(id))) return c.json({ error: 'Pack not found' }, 404);
    log.info('Form pack deleted', { formPackId: id });
    return c.json({ success: true });
  }),
);

export default app;
