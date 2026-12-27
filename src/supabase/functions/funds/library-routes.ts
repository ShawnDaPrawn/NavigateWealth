/**
 * The fund library's routes.
 *
 *   GET  /funds/library?q=&archived=1&offset=500
 *        Funds by name, matched against name, manager, category and
 *        ISIN. Any signed-in user: a policy's funds are read wherever the policy is.
 *        At most LIBRARY_LIST_LIMIT, with `truncated` when there are more;
 *        `offset` asks for the page after that many.
 *   GET  /funds/library?ids=<id>,<id>
 *        These funds, archived or not, for policies that hold a fund beyond
 *        the first page. At most LIBRARY_IDS_LIMIT ids, each a UUID.
 *   GET  /funds/library/usage
 *        How many active policies hold each fund, by id: the library's
 *        "Policies" column. Admins only, as it reads every client's policies.
 *   POST /funds/library
 *        Add a fund. Admins only.
 *   PUT  /funds/library/:id
 *        Change a fund, or archive it (`archived: true`) or bring it back.
 *        Admins only. An archived fund keeps its row so policies that hold it
 *        still read; it drops out of the list unless `archived=1`.
 *
 *        Only a super admin may change the figures of a fund that is on the
 *        website; another admin's go through the monthly update.
 *
 * Every body is checked by `parseFundInput`, the same rules the screen uses.
 * A name or an ISIN another fund in use already has is refused with 409.
 */
import type { Context, Hono, MiddlewareHandler } from 'npm:hono';

import { parseFundInput } from '../../../shared/funds/fund.ts';
import { changesWebsiteFigures } from '../../../shared/funds/website.ts';
import { DuplicateFundError, DuplicateIsinError, type FundStore } from './fund-store.ts';
import { readBody, signedInUserId, UUID } from './request.ts';

export const LIBRARY_LIST_LIMIT = 500;
export const LIBRARY_IDS_LIMIT = 100;

export interface LibraryRouteDeps {
  store: () => FundStore;
}

/** Whether a guard would let this request through, without answering for it. */
async function passes(guard: MiddlewareHandler, c: Context): Promise<boolean> {
  let passed = false;
  try {
    await guard(c, async () => {
      passed = true;
    });
  } catch {
    return false;
  }
  return passed;
}

function duplicate(c: Context, error: DuplicateFundError) {
  const code = error instanceof DuplicateIsinError ? 'DUPLICATE_ISIN' : 'DUPLICATE_FUND';
  return c.json({ error: error.message, code }, 409);
}

export function registerLibraryRoutes(
  app: Hono,
  guards: { admin: MiddlewareHandler; owner: MiddlewareHandler },
  deps: LibraryRouteDeps,
): void {
  const adminGuard = guards.admin;
  app.get('/funds/library', async (c) => {
    const idsParam = c.req.query('ids');
    if (idsParam !== undefined) {
      const ids = [...new Set(idsParam.split(',').filter(Boolean))];
      if (ids.length > LIBRARY_IDS_LIMIT || !ids.every((id) => UUID.test(id))) {
        return c.json(
          { error: `Give up to ${LIBRARY_IDS_LIMIT} fund ids`, code: 'VALIDATION_FAILED' },
          400,
        );
      }
      return c.json({ funds: await deps.store().byIds(ids), truncated: false });
    }
    const offset = Number(c.req.query('offset') ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) {
      return c.json({ error: 'Unknown page', code: 'VALIDATION_FAILED' }, 400);
    }
    const result = await deps.store().list({
      q: c.req.query('q') ?? undefined,
      limit: LIBRARY_LIST_LIMIT,
      offset,
      includeArchived: c.req.query('archived') === '1',
    });
    return c.json(result);
  });

  app.get('/funds/library/usage', adminGuard, async (c) => {
    return c.json({ counts: await deps.store().policyCounts() });
  });

  app.post('/funds/library', adminGuard, async (c) => {
    const parsed = parseFundInput(await readBody(c));
    if (!parsed.ok) {
      return c.json(
        { error: 'Check the fund', code: 'VALIDATION_FAILED', fields: parsed.errors },
        400,
      );
    }
    try {
      const fund = await deps.store().create(parsed.value, signedInUserId(c));
      return c.json({ fund }, 201);
    } catch (error) {
      if (error instanceof DuplicateFundError) return duplicate(c, error);
      throw error;
    }
  });

  app.put('/funds/library/:id', adminGuard, async (c) => {
    const id = c.req.param('id');
    if (!UUID.test(id)) return c.json({ error: 'Unknown fund', code: 'NOT_FOUND' }, 404);
    const body = await readBody(c);
    const parsed = parseFundInput(body);
    if (!parsed.ok) {
      return c.json(
        { error: 'Check the fund', code: 'VALIDATION_FAILED', fields: parsed.errors },
        400,
      );
    }
    const [current] = await deps.store().byIds([id]);
    if (!current) return c.json({ error: 'Unknown fund', code: 'NOT_FOUND' }, 404);
    if (
      current.onWebsite &&
      changesWebsiteFigures(current, parsed.value) &&
      !(await passes(guards.owner, c))
    ) {
      return c.json(
        {
          error:
            'This fund is on the website, so a super admin approves its figures. Add them under Monthly update.',
          code: 'WEBSITE_FIGURES',
        },
        403,
      );
    }
    const archived = (body as { archived?: unknown } | null)?.archived === true;
    try {
      const fund = await deps.store().update(id, parsed.value, archived, signedInUserId(c));
      if (!fund) return c.json({ error: 'Unknown fund', code: 'NOT_FOUND' }, 404);
      return c.json({ fund });
    } catch (error) {
      if (error instanceof DuplicateFundError) return duplicate(c, error);
      throw error;
    }
  });
}
