/**
 * The public "Our Funds" page.
 *
 *   GET  /funds/website
 *        The funds on the website, with only the fields the page shows
 *        (`publicFund`). Anyone, with no session: it is registered above the
 *        session guard.
 *   POST /funds/website  { add: [<fund id>], remove: [<fund id>] }
 *        Puts funds on the website or takes them off. Super admins only. A
 *        fund with no asset manager is refused. One with no figures yet is
 *        listed without them.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import {
  publicFund,
  websiteGaps,
  type PublicFund,
  type PublicFundList,
  type WebsiteAnswer,
} from '../../../shared/funds/website.ts';
import type { FundStore } from './fund-store.ts';
import { LIBRARY_LIST_LIMIT } from './library-routes.ts';
import { readBody, signedInUserId, UUID } from './request.ts';

interface WebsiteDeps {
  store: () => FundStore;
}

/** How long a browser may reuse the public list. Approved figures show within this. */
export const PUBLIC_LIST_CACHE_SECONDS = 300;

export function registerPublicFunds(app: Hono, deps: WebsiteDeps): void {
  app.get('/funds/website', async (c) => {
    const funds = (await deps.store().onWebsite())
      .map(publicFund)
      .filter((fund): fund is PublicFund => fund !== null);
    c.header('Cache-Control', `public, max-age=${PUBLIC_LIST_CACHE_SECONDS}`);
    return c.json({ funds } satisfies PublicFundList);
  });
}

function idList(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > LIBRARY_LIST_LIMIT) return null;
  const ids = [...new Set(value)];
  return ids.every((id) => typeof id === 'string' && UUID.test(id)) ? (ids as string[]) : null;
}

export function registerWebsiteRoutes(
  app: Hono,
  ownerGuard: MiddlewareHandler,
  deps: WebsiteDeps,
): void {
  app.post('/funds/website', ownerGuard, async (c) => {
    const body = (await readBody(c)) as { add?: unknown; remove?: unknown } | null;
    const add = idList(body?.add);
    const remove = idList(body?.remove);
    if (!add || !remove || add.length + remove.length === 0) {
      return c.json({ error: 'Choose funds to add or remove', code: 'VALIDATION_FAILED' }, 400);
    }

    const refused: WebsiteAnswer['refused'] = [];
    const found = new Map((await deps.store().byIds(add)).map((fund) => [fund.id, fund]));
    const ready = add.filter((id) => {
      const fund = found.get(id);
      const reason = !fund
        ? 'It is no longer in the library.'
        : fund.archived
          ? 'It is archived.'
          : websiteGaps(fund).length > 0
            ? `Still needs: ${websiteGaps(fund).join(', ')}.`
            : null;
      if (reason) refused.push({ id, fund: fund?.name ?? '', reason });
      return !reason;
    });

    const userId = signedInUserId(c);
    const added = await deps.store().setOnWebsite(ready, true, userId);
    const removed = await deps.store().setOnWebsite(remove, false, userId);
    return c.json({ added, removed, refused } satisfies WebsiteAnswer);
  });
}
