/**
 * The fund library's routes.
 *
 *   GET  /funds/library?q=&archived=1
 *        Funds by name, matched against name, manager and category. Any
 *        signed-in user: a policy's funds are read wherever the policy is.
 *        At most LIBRARY_LIST_LIMIT, with `truncated` when there are more.
 *   POST /funds/library
 *        Add a fund. Admins only.
 *   PUT  /funds/library/:id
 *        Change a fund, or archive it (`archived: true`) or bring it back.
 *        Admins only. An archived fund keeps its row so policies that hold it
 *        still read; it drops out of the list unless `archived=1`.
 *
 * Every body is checked by `parseFundInput`, the same rules the screen uses.
 * A name another fund in use already has is refused with 409.
 */
import type { Context, Hono, MiddlewareHandler } from 'npm:hono';

import { parseFundInput } from '../../../shared/funds/fund.ts';
import { DuplicateFundError, type FundStore } from './fund-store.ts';

export const LIBRARY_LIST_LIMIT = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface LibraryRouteDeps {
  store: () => FundStore;
}

function signedInUserId(c: Context): string {
  const user = (c as unknown as { get(key: string): unknown }).get('user') as
    { id?: unknown } | undefined;
  return typeof user?.id === 'string' ? user.id : '';
}

async function readBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

function duplicate(c: Context) {
  return c.json(
    { error: 'A fund with this name is already in the library', code: 'DUPLICATE_FUND' },
    409,
  );
}

export function registerLibraryRoutes(
  app: Hono,
  adminGuard: MiddlewareHandler,
  deps: LibraryRouteDeps,
): void {
  app.get('/funds/library', async (c) => {
    const result = await deps.store().list({
      q: c.req.query('q') ?? undefined,
      limit: LIBRARY_LIST_LIMIT,
      includeArchived: c.req.query('archived') === '1',
    });
    return c.json(result);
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
      if (error instanceof DuplicateFundError) return duplicate(c);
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
    const archived = (body as { archived?: unknown } | null)?.archived === true;
    try {
      const fund = await deps.store().update(id, parsed.value, archived, signedInUserId(c));
      if (!fund) return c.json({ error: 'Unknown fund', code: 'NOT_FOUND' }, 404);
      return c.json({ fund });
    } catch (error) {
      if (error instanceof DuplicateFundError) return duplicate(c);
      throw error;
    }
  });
}
