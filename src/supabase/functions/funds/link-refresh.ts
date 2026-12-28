/**
 * Keeps each fund's fact sheet link on the newest sheet, without a model.
 *
 *   POST /funds/jobs/refresh-links
 *        Called by pg_cron (`fund-link-refresh`, migration
 *        20261228132805_fund_link_refresh) with the cron token and no session. Looks at
 *        most LINK_BATCH links that were not looked at for LOOK_AGAIN_DAYS.
 *
 * Most managers replace the file at one address, so the link never changes.
 * For the others the newest address comes from the page on which the manager
 * lists its sheets (`sheet-lists.ts`), or from the month in the link
 * (`dated-link.ts`). No sheet is opened: a list page is read, or the site is
 * asked for a file's headers. A site whose `robots.txt` asks programs to leave
 * a file alone is not asked about it.
 *
 * What a look came to is recorded on the fund:
 * - `ok`: the link works, and nothing says its sheet is old;
 * - `old`: the sheet is over OLD_AFTER_DAYS old, by the month in its link or
 *   the day its file last changed;
 * - `broken`: the site says there is nothing at the address;
 * - `unknown`: the site did not say, or asks not to be asked.
 *
 * A monthly routine searches the web for the `old` and `broken` ones, and for
 * funds with no link (docs/architecture/fund-library.md, "Searching for sheets").
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { fetchLinkedBytes, fetchLinkHead } from '../server/kb-link-fetcher.ts';
import { monthInLink, newerMonthLinks } from './dated-link.ts';
import type { FundStore } from './fund-store.ts';
import { createRobotsCheck } from './link-only.ts';
import { pool } from './pool.ts';
import { listedLink, listFor, pdfLinks, type SheetList } from './sheet-lists.ts';

export type LinkResult = 'ok' | 'old' | 'broken' | 'unknown';

/** A fund's link, as the check needs it. */
export interface DueLink {
  id: string;
  url: string;
  /** Whether the fund shows figures, which change together with their sheet. */
  hasFigures: boolean;
}

export interface LinkLook {
  at: string;
  result: LinkResult;
  /** The newer sheet's address, if there is one. */
  movedTo: string | null;
}

/** With six calls a night, 2,000 links are looked at every week. */
export const LINK_BATCH = 60;
export const LOOK_AT_ONCE = 6;
/** Past this far into a call, no further link is started; it stays due. */
export const START_WITHIN_MS = 80_000;
export const LOOK_AGAIN_DAYS = 7;
/** Longer than a quarterly sheet takes to be replaced. */
export const OLD_AFTER_DAYS = 120;

const DAY_MS = 24 * 60 * 60 * 1000;
const GONE = new Set([404, 410]);

type Head = Awaited<ReturnType<typeof fetchLinkHead>>;

/** The web, as the check sees it. Both throw when the site cannot be asked. */
export interface LinkSite {
  /** The page at an address. */
  page: (url: string) => Promise<string>;
  head: (url: string) => Promise<Head>;
}

export interface LinkRefreshDeps {
  store: () => FundStore;
  site: LinkSite;
  now?: () => Date;
  clock?: () => number;
  warn?: (message: string, detail?: Record<string, unknown>) => void;
}

/** The real web, asked only where its robots.txt allows. */
export function createLinkSite(allowed = createRobotsCheck()): LinkSite {
  const ask = async (url: string) => {
    if (!(await allowed(url))) throw new Error('The site asks programs not to open this address.');
  };
  return {
    page: async (url) => new TextDecoder().decode((await fetchLinkedBytes(url, ask)).bytes),
    head: (url) => fetchLinkHead(url, ask),
  };
}

const isSheet = (head: Head): boolean =>
  head.status === 200 && head.contentType === 'application/pdf';

/**
 * A page where a sheet should be, or "too many requests": the site is asking
 * the visitor to prove it is a person. It is not asked again in this call.
 */
const isRefusal = (head: Head): boolean =>
  head.status === 429 || (head.status === 200 && head.contentType === 'text/html');

/** The newest later month's file that is there, or null. */
async function newerMonth(url: string, site: LinkSite, now: Date): Promise<string | null> {
  for (const later of newerMonthLinks(url, now)) {
    if (isSheet(await site.head(later))) return later;
  }
  return null;
}

async function lookAt(
  url: string,
  listed: readonly string[],
  site: LinkSite,
  now: Date,
): Promise<Pick<LinkLook, 'result' | 'movedTo'>> {
  const isOld = (date: Date | null) =>
    date !== null && now.getTime() - date.getTime() > OLD_AFTER_DAYS * DAY_MS;

  const onList = listedLink(url, listed);
  const newest = onList ?? (await newerMonth(url, site, now)) ?? url;
  const movedTo = newest === url ? null : newest;
  // A list links only files that are there, so its word is enough.
  if (onList || movedTo) return { result: isOld(monthInLink(newest)) ? 'old' : 'ok', movedTo };

  const head = await site.head(url);
  if (GONE.has(head.status)) return { result: 'broken', movedTo };
  if (head.status !== 200 || isRefusal(head)) return { result: 'unknown', movedTo };
  return { result: isOld(monthInLink(url) ?? head.lastModified) ? 'old' : 'ok', movedTo };
}

export interface LinkRefreshRun {
  looked: number;
  moved: number;
  results: Partial<Record<LinkResult, number>>;
}

/** One scheduled call: the due links, the longest unlooked first, each recorded. */
export async function runLinkRefresh(deps: LinkRefreshDeps): Promise<LinkRefreshRun> {
  const now = (deps.now ?? (() => new Date()))();
  const clock = deps.clock ?? Date.now;
  const started = clock();

  const refused = new Set<string>();
  const site: LinkSite = {
    page: deps.site.page,
    head: async (url) => {
      const { host } = new URL(url);
      if (refused.has(host)) throw new Error('The site refused an earlier request.');
      const head = await deps.site.head(url);
      if (isRefusal(head)) refused.add(host);
      return head;
    },
  };

  /** Each list is read once a call. A page that cannot be read lists nothing. */
  const lists = new Map<SheetList, Promise<string[]>>();
  const listedFor = (url: string): Promise<string[]> => {
    const list = listFor(url);
    if (!list) return Promise.resolve([]);
    let links = lists.get(list);
    if (!links) {
      const read = async (page: string) => {
        try {
          return pdfLinks(await site.page(page), page);
        } catch (error) {
          deps.warn?.('Fact sheet list not read', { page, error: String(error) });
          return [];
        }
      };
      links = Promise.all(list.pages.map(read)).then((pages) => [...new Set(pages.flat())]);
      lists.set(list, links);
    }
    return links;
  };

  const checkedBefore = new Date(now.getTime() - LOOK_AGAIN_DAYS * DAY_MS).toISOString();
  const due = await deps.store().dueLinks({ checkedBefore, limit: LINK_BATCH });
  const looks = await pool(
    due,
    LOOK_AT_ONCE,
    async (link) => {
      let look: Pick<LinkLook, 'result' | 'movedTo'>;
      try {
        look = await lookAt(link.url, await listedFor(link.url), site, now);
      } catch {
        look = { result: 'unknown', movedTo: null };
      }
      await deps.store().recordLink(link, { at: now.toISOString(), ...look });
      return look;
    },
    () => clock() - started <= START_WITHIN_MS,
  );

  const results: LinkRefreshRun['results'] = {};
  for (const { result } of looks) results[result] = (results[result] ?? 0) + 1;
  return { looked: looks.length, moved: looks.filter((look) => look.movedTo).length, results };
}

export function registerLinkRefreshJob(
  app: Hono,
  cronGuard: MiddlewareHandler,
  deps: LinkRefreshDeps,
) {
  app.post('/funds/jobs/refresh-links', cronGuard, async (c) => c.json(await runLinkRefresh(deps)));
}
