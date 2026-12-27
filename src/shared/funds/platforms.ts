/**
 * The funds a product provider's platform offers, from the list it publishes
 * (an Excel or CSV file), and how that list compares with the fund library.
 *
 * Platforms overlap, and a fund may be class A on one and class C on another,
 * with a different ISIN. So a list is matched on ISIN first, then on the
 * fund's name without its class; a match on the name alone is put to the
 * owner ("Same fund" or "Separate fund"), never assumed.
 *
 * Shared by the admin and the `funds` Edge Function.
 * See docs/architecture/fund-library.md, "Platforms".
 */
import { ANNUAL_COST_MAX, fundNameKey, type Fund } from './fund.ts';
import { isIsin, normaliseIsin, SHARE_CLASS_MAX, type FundCurrency } from './identity.ts';

export const PLATFORM_NAME_MAX = 60;
/** Funds one import may add, and links it may write or remove. */
export const PLATFORM_ADD_MAX = 150;
export const PLATFORM_LINKS_MAX = 600;

/** One share class on a platform's list. */
export interface ListedClass {
  isin: string;
  shareClass: string | null;
  /** The annual cost the list gives, in percent. */
  annualCost: number | null;
}

/** One line of a platform's list. */
export interface ListedFund extends ListedClass {
  /** The name as the list has it, class included. */
  name: string;
  manager: string | null;
  category: string | null;
  currency: FundCurrency;
  sheetUrl: string | null;
}

/** A library fund on a platform, in one share class. */
export interface PlatformLink extends ListedClass {
  platform: string;
  fundId: string;
  /** The day it was last seen on the platform's list (YYYY-MM-DD). */
  seenOn: string;
}

/** What POST /funds/platforms takes. */
export interface PlatformImport {
  platform: string;
  /** Classes on the list that are funds in the library. */
  links: Array<ListedClass & { fundId: string }>;
  /** Funds to add to the library; `others` are its further classes on the list. */
  add: Array<ListedFund & { others: ListedClass[] }>;
  /** ISINs no longer on the platform. */
  remove: string[];
}

export interface PlatformAnswer {
  added: number;
  linked: number;
  removed: number;
  /** Funds taken off the website, being on no platform any more. */
  offWebsite: string[];
  refused: Array<{ isin: string; fund: string; reason: string }>;
}

// ── Reading a list ──────────────────────────────────────────────────────────

/** "(Class A)", with anything a platform calls a class: "(Class RRFA)", "(Class 1)", "(Class Fixed Fee)". */
const CLASS_NAMED = /\s*[([]\s*class\s+([a-z0-9][a-z0-9 ]{0,19}?)\s*[)\]]/i;
/** The currency in brackets, which some lists put after the class. */
const CURRENCY_AT_END = /\s*[([]\s*(?:ZAR|USD|GBP|EUR|CHF|JPY|AUD)(?:\s+hedged)?\s*[)\]]$/i;
const PLAIN_CURRENCY = /\s*[([]\s*(?:ZAR|USD|GBP|EUR|CHF|JPY|AUD)\s*[)\]]$/i;
const CLASS_AT_END = [
  /\s*[([]\s*([A-Z]\d{0,2})\s*[)\]]$/i,
  /[\s,–-]+class\s+([A-Z]{1,3}\d{0,2})$/i,
  /[\s,–-]+([A-Z]\d{0,2})$/,
];

/** A code in capitals; a word ("Fixed Fee") as the list has it. */
const classText = (raw: string) => (/[a-z]{3}/.test(raw) ? raw : raw.toUpperCase());

/**
 * "Coronation Top 20 Fund (P)" → "Coronation Top 20 Fund" and "P". A currency
 * stays in the name: "Orbis Fund (Class A) (USD)" → "Orbis Fund (USD)" and "A".
 */
export function splitShareClass(name: string): { name: string; shareClass: string | null } {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  const named = CLASS_NAMED.exec(trimmed);
  if (named && named.index > 3) {
    const after = trimmed.slice(named.index + named[0].length);
    if (!after || CURRENCY_AT_END.exec(after)?.index === 0) {
      return { name: trimmed.slice(0, named.index) + after, shareClass: classText(named[1]) };
    }
  }
  for (const pattern of CLASS_AT_END) {
    const match = pattern.exec(trimmed);
    if (match && match.index > 3) {
      return { name: trimmed.slice(0, match.index).trim(), shareClass: match[1].toUpperCase() };
    }
  }
  return { name: trimmed, shareClass: null };
}

/**
 * The name without its class, its currency or the word "fund", for telling
 * lookalikes. "(USD hedged)" stays: that is another fund's return.
 */
export const lookalikeKey = (name: string): string =>
  fundNameKey(splitShareClass(name).name.replace(PLAIN_CURRENCY, ''))
    .split(' ')
    .filter((word) => word !== 'fund' && word !== 'the')
    .join(' ');

type Column = 'isin' | 'name' | 'manager' | 'shareClass' | 'currency' | 'category' | 'sheet';

const COLUMN: Array<[Column, RegExp]> = [
  ['isin', /\bisin\b/],
  ['sheet', /fact ?sheet|\bmdd\b|minimum disclosure/],
  ['currency', /currency|\bccy\b/],
  ['category', /category|sector|asset class/],
  ['shareClass', /\bclass\b/],
  ['manager', /manager|management company|\bmanco\b|investment house/],
  ['name', /\b(fund|portfolio|instrument|investment)\b|^name$/],
];
/** Best first: the total investment charge, then the total expense ratio. */
const COST = [/\btic\b|total investment charge/, /\bter\b|total expense ratio/];

/** "Fund code" and "Fund fee" are not the fund's name; "ISIN code" is its ISIN, and "Currency code" its currency. */
const NOT_THE_THING = /\b(code|size|type|id|fees?|days)\b/;
const CODED = new Set<Column>(['isin', 'currency']);

const HEADER_WITHIN = 40;

interface Header {
  at: number;
  column: Partial<Record<Column, number>>;
  cost: number;
  /** The cost column's heading says percent, so its figures are not fractions. */
  costInPercent: boolean;
}

function findHeader(rows: readonly string[][]): Header | null {
  for (let at = 0; at < Math.min(rows.length, HEADER_WITHIN); at += 1) {
    const cells = rows[at].map((cell) =>
      cell
        .toLowerCase()
        .replace(/[\s_]+/g, ' ')
        .trim(),
    );
    if (!cells.some((cell) => COLUMN[0][1].test(cell) && cell.length < 40)) continue;
    const column: Header['column'] = {};
    const cost = COST.map((p) => cells.findIndex((cell) => p.test(cell))).find((i) => i >= 0);
    cells.forEach((cell, i) => {
      if (i === cost) return;
      const found = COLUMN.find(([, pattern]) => pattern.test(cell))?.[0];
      // The first column of a kind wins, but "Fund name" beats "Fund code".
      if (found === 'name' && /\bname\b/.test(cell)) column.name = i;
      else if (
        found &&
        column[found] === undefined &&
        (CODED.has(found) || !NOT_THE_THING.test(cell))
      ) {
        column[found] = i;
      }
    });
    // Without its ISINs a list reads as empty, and every fund on the platform as gone.
    if (column.name !== undefined && column.isin !== undefined) {
      const costInPercent = cost !== undefined && /%|\bper ?cent/.test(cells[cost]);
      return { at, column, cost: cost ?? -1, costInPercent };
    }
  }
  return null;
}

const CURRENCY_WORDS: Array<[RegExp, FundCurrency]> = [
  [/\b(zar|rands?|south african)\b/i, 'ZAR'],
  [/\b(usd|us dollars?)\b|us\$|^\$$/i, 'USD'],
  [/\b(gbp|sterling|british pounds?)\b|£/i, 'GBP'],
  [/\b(eur|euros?)\b|€/i, 'EUR'],
  [/\b(chf|swiss francs?)\b/i, 'CHF'],
  [/\b(jpy|yen)\b/i, 'JPY'],
  [/\b(aud|australian dollars?)\b/i, 'AUD'],
];

const currencyIn = (text: string): FundCurrency | null =>
  CURRENCY_WORDS.find(([pattern]) => pattern.test(text))?.[1] ?? null;

/**
 * Costs as percentages. Where neither the heading nor any cell says percent and
 * nothing is above 0.1, the list either stores 1.52% as 0.0152 or holds only
 * very cheap funds. Four decimals mean the first; without them the costs are
 * left out, and come from the fact sheets.
 */
function costReader(cells: string[], inPercent: boolean): (cell: string) => number | null {
  const read = (cell: string): number | null => {
    const match = /^(\d+(?:[.,]\d+)?)\s*%?$/.exec(cell.trim());
    return match ? Number(match[1].replace(',', '.')) : null;
  };
  const values = cells.map(read).filter((v): v is number => v !== null);
  const eitherUnit =
    !inPercent &&
    values.length > 0 &&
    !cells.some((c) => c.includes('%')) &&
    values.every((value) => value <= 0.1);
  const fractions = eitherUnit && cells.some((c) => /[.,]\d{4}/.test(c));
  return (cell) => {
    const value = read(cell);
    if (value === null || (eitherUnit && !fractions)) return null;
    const percent = Math.round(value * (fractions ? 100 : 1) * 1000) / 1000;
    return percent <= ANNUAL_COST_MAX ? percent : null;
  };
}

export interface PlatformList {
  funds: ListedFund[];
  /** Lines left out, each with why. */
  /** Its ISIN is given where that could be read, for the fund is still on the list. */
  refused: Array<{ line: number; fund: string; reason: string; isin?: string }>;
}

/** Reads one sheet of a platform's file; null when it holds no list with an ISIN column. */
export function readPlatformList(rows: readonly string[][]): PlatformList | null {
  const header = findHeader(rows);
  if (!header) return null;
  const { column, cost, costInPercent } = header;
  const lines = rows.slice(header.at + 1);
  const costOf = costReader(cost < 0 ? [] : lines.map((row) => row[cost] ?? ''), costInPercent);

  const funds: ListedFund[] = [];
  const refused: PlatformList['refused'] = [];
  const seen = new Set<string>();
  lines.forEach((row, i) => {
    const at = (key: Column) => {
      const index = column[key];
      return index === undefined ? '' : (row[index] ?? '').trim();
    };
    const name = at('name').replace(/\s+/g, ' ');
    const isin = normaliseIsin(at('isin'));
    // A heading between groups of funds, or a note under the table.
    if (!name || (!isin && row.filter((cell) => cell.trim()).length < 3)) return;
    const refuse = (reason: string, valid?: string) =>
      refused.push({
        line: header.at + 2 + i,
        fund: name.slice(0, 120),
        reason,
        ...(valid && { isin: valid }),
      });
    if (!isin) return refuse('No ISIN.');
    if (!isIsin(isin)) return refuse(`${isin.slice(0, 20)} is not an ISIN.`);
    if (seen.has(isin)) return;
    seen.add(isin);
    // Only a South African ISIN says its currency; a foreign fund's must be given.
    const currency =
      currencyIn(at('currency')) ?? currencyIn(name) ?? (isin.startsWith('ZA') ? 'ZAR' : null);
    if (!currency) return refuse('A foreign fund, and the list gives no currency.', isin);
    const split = splitShareClass(name);
    const sheet = at('sheet');
    funds.push({
      isin,
      name: name.slice(0, 160),
      manager: at('manager').slice(0, 120) || null,
      category: at('category').slice(0, 120) || null,
      shareClass:
        at('shareClass')
          .replace(/^class\s+/i, '')
          .slice(0, SHARE_CLASS_MAX) || split.shareClass,
      currency,
      annualCost: cost < 0 ? null : costOf(row[cost] ?? ''),
      sheetUrl: /^https:\/\/\S+$/.test(sheet) ? sheet : null,
    });
  });
  return { funds, refused };
}

// ── Comparing it with the library ───────────────────────────────────────────

/** A fund on the list with every class of it the list has, the usual one first. */
export interface ListedGroup {
  key: string;
  classes: ListedFund[];
}

export interface PlatformComparison {
  /** Classes already in the library, or already linked to a fund in it. */
  known: Array<{ listed: ListedFund; fund: Fund }>;
  /** Funds that look like another share class of one in the library. */
  alike: Array<ListedGroup & { fund: Fund }>;
  fresh: ListedGroup[];
  /** Funds on this platform until now, and not on its new list. */
  gone: Array<{ link: PlatformLink; fund: Fund; elsewhere: string[] }>;
}

/** Class A first, being the class most people hold, then as listed. */
const usualFirst = (a: ListedFund, b: ListedFund) =>
  Number(b.shareClass === 'A') - Number(a.shareClass === 'A');

export function comparePlatformList(
  listed: readonly ListedFund[],
  platform: string,
  library: readonly Fund[],
  links: readonly PlatformLink[],
  /** ISINs of lines on the list that were left out. */
  leftOut: readonly string[] = [],
): PlatformComparison {
  const funds = library.filter((fund) => !fund.archived);
  const byId = new Map(funds.map((fund) => [fund.id, fund]));
  const byIsin = new Map<string, Fund>();
  for (const link of links) {
    const fund = byId.get(link.fundId);
    if (fund) byIsin.set(link.isin, fund);
  }
  for (const fund of funds) if (fund.isin) byIsin.set(fund.isin, fund);
  // Currency is part of the key: a rand feeder is not a class of the dollar fund.
  const keyOf = (name: string, currency: FundCurrency) => `${lookalikeKey(name)} ${currency}`;
  const byKey = new Map(funds.map((fund) => [keyOf(fund.name, fund.currency), fund]));

  const known: PlatformComparison['known'] = [];
  const groups = new Map<string, ListedFund[]>();
  for (const line of listed) {
    const fund = byIsin.get(line.isin);
    if (fund) known.push({ listed: line, fund });
    else {
      const key = keyOf(line.name, line.currency);
      groups.set(key, [...(groups.get(key) ?? []), line]);
    }
  }

  const alike: PlatformComparison['alike'] = [];
  const fresh: ListedGroup[] = [];
  for (const [key, lines] of groups) {
    const group = { key, classes: [...lines].sort(usualFirst) };
    const fund = byKey.get(key);
    if (fund) alike.push({ ...group, fund });
    else fresh.push(group);
  }
  fresh.sort((a, b) => a.classes[0].name.localeCompare(b.classes[0].name));

  const onList = new Set([...listed.map((line) => line.isin), ...leftOut]);
  const stillHere = new Set(known.map(({ fund }) => fund.id));
  const gone = links.flatMap((link) => {
    const fund = byId.get(link.fundId);
    if (!fund || link.platform !== platform || onList.has(link.isin)) return [];
    // Another class of it is on the new list, so the fund itself is not gone.
    const elsewhere = [
      ...(stillHere.has(fund.id) ? [platform] : []),
      ...new Set(
        links.filter((l) => l.fundId === fund.id && l.platform !== platform).map((l) => l.platform),
      ),
    ];
    return [{ link, fund, elsewhere }];
  });
  return { known, alike, fresh, gone };
}

/**
 * The name to save a listed fund under: without its class. "(USD)" goes too,
 * as most foreign funds are in dollars; another currency stays, because two
 * funds in the library cannot have one name.
 */
export const libraryName = (listed: ListedFund): string =>
  splitShareClass(listed.name).name.replace(/\s*[([]\s*(?:USD|ZAR)\s*[)\]]$/i, '');

export const isPlatformName = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim() === value &&
  value.length >= 2 &&
  value.length <= PLATFORM_NAME_MAX;

/** A share class as sent, checked; null when it is not one. */
export function parseListedClass(raw: unknown): ListedClass | null {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const { isin, shareClass = null, annualCost = null } = body;
  if (typeof isin !== 'string' || !isIsin(isin)) return null;
  if (
    shareClass !== null &&
    (typeof shareClass !== 'string' || !shareClass || shareClass.length > SHARE_CLASS_MAX)
  ) {
    return null;
  }
  if (
    annualCost !== null &&
    (typeof annualCost !== 'number' || !(annualCost >= 0 && annualCost <= ANNUAL_COST_MAX))
  ) {
    return null;
  }
  return { isin, shareClass, annualCost };
}
