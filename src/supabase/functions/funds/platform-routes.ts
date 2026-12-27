/**
 * The platforms funds are offered on.
 *
 *   GET  /funds/platforms
 *        Every library fund's classes on every platform. Admins only.
 *   POST /funds/platforms  (`PlatformImport`)
 *        Saves a platform's list as the owner settled it on the screen: links
 *        classes to library funds, adds the funds chosen, and removes classes
 *        no longer listed. Super admins only, because a fund left on no
 *        platform comes off the website. Added funds go on it, as the page
 *        lists every fund on offer; their figures follow once approved.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { ASSET_CLASSES, parseFundInput, RETURN_PERIODS } from '../../../shared/funds/fund.ts';
import { isIsin } from '../../../shared/funds/identity.ts';
import {
  isPlatformName,
  parseListedClass,
  PLATFORM_ADD_MAX,
  PLATFORM_LINKS_MAX,
  type ListedClass,
  type PlatformAnswer,
} from '../../../shared/funds/platforms.ts';
import { websiteGaps } from '../../../shared/funds/website.ts';
import { DuplicateFundError, type FundStore } from './fund-store.ts';
import type { PlatformStore } from './platform-store.ts';
import { readBody, signedInUserId, UUID } from './request.ts';

export interface PlatformRouteDeps {
  store: () => FundStore;
  platforms: () => PlatformStore;
  now?: () => Date;
}

type Linked = ListedClass & { fundId: string };

const list = (value: unknown, max: number): unknown[] | null =>
  value === undefined ? [] : Array.isArray(value) && value.length <= max ? value : null;

const emptyOf = (keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, null]));

async function fundsById(store: FundStore, ids: string[]) {
  return new Map((await store.byIds(ids)).map((fund) => [fund.id, fund]));
}

export function registerPlatformRoutes(
  app: Hono,
  guards: { admin: MiddlewareHandler; owner: MiddlewareHandler },
  deps: PlatformRouteDeps,
): void {
  app.get('/funds/platforms', guards.admin, async (c) =>
    c.json({ links: await deps.platforms().all() }),
  );

  app.post('/funds/platforms', guards.owner, async (c) => {
    const body = ((await readBody(c)) ?? {}) as Record<string, unknown>;
    const links = list(body.links, PLATFORM_LINKS_MAX);
    const add = list(body.add, PLATFORM_ADD_MAX);
    const remove = list(body.remove, PLATFORM_LINKS_MAX);
    if (!isPlatformName(body.platform) || !links || !add || !remove) {
      return c.json({ error: 'Check the platform list', code: 'VALIDATION_FAILED' }, 400);
    }
    const { platform } = body;
    const userId = signedInUserId(c);
    const refused: PlatformAnswer['refused'] = [];
    const save: Linked[] = [];

    const wanted = links.map((raw) => ({
      listed: parseListedClass(raw),
      fundId: String((raw as { fundId?: unknown } | null)?.fundId ?? ''),
    }));
    const inLibrary = await fundsById(
      deps.store(),
      [...new Set(wanted.map((w) => w.fundId))].filter((id) => UUID.test(id)),
    );
    for (const { listed, fundId } of wanted) {
      if (listed && inLibrary.has(fundId)) save.push({ ...listed, fundId });
      else {
        refused.push({
          isin: listed?.isin ?? '',
          fund: inLibrary.get(fundId)?.name ?? '',
          reason: listed ? 'The fund is no longer in the library.' : 'The line could not be read.',
        });
      }
    }
    const linked = save.length;

    let added = 0;
    const show: string[] = [];
    for (const raw of add) {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const listed = parseListedClass(item);
      const parsed = parseFundInput({
        ...item,
        asisaCategory: item.category,
        factSheetUrl: item.sheetUrl,
        // Figures come only from a fact sheet, through the monthly update.
        factSheetDate: null,
        inceptionDate: null,
        offshore: null,
        mix: emptyOf(ASSET_CLASSES),
        returns: emptyOf(RETURN_PERIODS),
      });
      const label = { isin: listed?.isin ?? '', fund: String(item.name ?? '').slice(0, 160) };
      if (!listed || !parsed.ok) {
        const why = parsed.ok ? 'No valid ISIN' : Object.values(parsed.errors)[0];
        refused.push({ ...label, reason: `${why}.` });
        continue;
      }
      try {
        const fund = await deps.store().create(parsed.value, userId);
        added += 1;
        if (websiteGaps(fund).length === 0) show.push(fund.id);
        const others = (Array.isArray(item.others) ? item.others.slice(0, 20) : [])
          .map(parseListedClass)
          .filter((other): other is ListedClass => other !== null);
        for (const one of [listed, ...others]) save.push({ ...one, fundId: fund.id });
      } catch (error) {
        if (!(error instanceof DuplicateFundError)) throw error;
        refused.push({ ...label, reason: `${error.message}.` });
      }
    }

    // One row a class: Postgres refuses an upsert that names a row twice.
    const today = (deps.now ?? (() => new Date()))().toISOString().slice(0, 10);
    const once = [...new Map(save.map((link) => [link.isin, link])).values()];
    await deps.platforms().save(platform, once, today);
    await deps.store().setOnWebsite(show, true, userId);

    const kept = new Set(once.map((link) => link.isin));
    const isins = [...new Set(remove)].filter(
      (isin): isin is string => typeof isin === 'string' && isIsin(isin) && !kept.has(isin),
    );
    const left = await deps.platforms().remove(platform, isins);
    const offered = new Set((await deps.platforms().all()).map((link) => link.fundId));
    const nowhere = [...new Set(left)].filter((id) => !offered.has(id));
    const off = [...(await fundsById(deps.store(), nowhere)).values()].filter((f) => f.onWebsite);
    await deps.store().setOnWebsite(
      off.map((fund) => fund.id),
      false,
      userId,
    );

    return c.json({
      added,
      linked,
      removed: left.length,
      offWebsite: off.map((fund) => fund.name),
      refused,
    } satisfies PlatformAnswer);
  });
}
