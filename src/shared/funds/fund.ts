/**
 * A fund in the fund library: what it is (name, manager, ASISA category, ISIN
 * and share class, the currency it is priced in and when it started), what it
 * holds (its asset mix and how much is offshore) and what it costs
 * (its annual cost), from its latest fact sheet.
 *
 * Shared by the admin and the `funds` Edge Function, so it imports
 * only `identity.ts`. The library is the table `public.funds` (migration `..._fund_library.sql`);
 * see docs/architecture/fund-library.md.
 */

import {
  isFundCurrency,
  isIsin,
  normaliseIsin,
  SHARE_CLASS_MAX,
  type FundCurrency,
} from './identity.ts';

/** The asset classes a fact sheet splits a fund into. They add up to 100%. */
export const ASSET_CLASSES = ['equity', 'bonds', 'property', 'cash', 'other'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  equity: 'Equity',
  bonds: 'Bonds',
  property: 'Property',
  cash: 'Cash',
  other: 'Other',
};

/** Each class in percent; null where the fact sheet does not give it. */
export type AssetMix = Record<AssetClass, number | null>;

/** The periods a fact sheet gives returns for, annualised beyond one year. */
export const RETURN_PERIODS = ['y1', 'y3', 'y5', 'y10', 'si'] as const;
export type ReturnPeriod = (typeof RETURN_PERIODS)[number];

export const RETURN_PERIOD_LABEL: Record<ReturnPeriod, string> = {
  y1: '1 year',
  y3: '3 years',
  y5: '5 years',
  y10: '10 years',
  si: 'Since inception',
};

/** Each period's return in percent, after fees; null where the fact sheet does not give it. */
export type FundReturns = Record<ReturnPeriod, number | null>;

/**
 * What the monthly refresh last did with a fund's fact sheet:
 * - `updated`: its figures were approved and saved;
 * - `waiting`: read it, and its figures wait for the owner to approve them;
 * - `current`: the library already has the latest sheet, or the owner kept
 *   the current figures;
 * - `held`: read it, but its figures failed a check, `note` says why;
 * - `failed`: could not fetch or read it, `note` says why.
 */
export const FACT_SHEET_CHECK_RESULTS = [
  'updated',
  'waiting',
  'current',
  'held',
  'failed',
] as const;
export type FactSheetCheckResult = (typeof FACT_SHEET_CHECK_RESULTS)[number];

export interface FactSheetCheck {
  /** When the refresh last looked (ISO timestamp). */
  at: string;
  result: FactSheetCheckResult;
  note: string;
}

export interface Fund {
  id: string;
  name: string;
  manager: string | null;
  asisaCategory: string | null;
  /** The ISIN of the share class these figures are for. */
  isin: string | null;
  /** That share class as the manager writes it: "A", "B1", "R". */
  shareClass: string | null;
  /** The currency the fund is priced in, and so what its returns are in. */
  currency: FundCurrency;
  /** When the share class started (YYYY-MM-DD). */
  inceptionDate: string | null;
  mix: AssetMix;
  /** Share held offshore, in percent. Across the classes, not one of them. */
  offshore: number | null;
  /** Total annual cost (TIC, or TER where no TIC is published), in percent. */
  annualCost: number | null;
  /** The date of the fact sheet these figures come from (YYYY-MM-DD). */
  factSheetDate: string | null;
  /** Where the fund's fact sheet is published (https). */
  factSheetUrl: string | null;
  /** Returns at the fact sheet date. */
  returns: FundReturns;
  /** The monthly refresh's last look at the sheet; null before its first. */
  factSheetCheck: FactSheetCheck | null;
  archived: boolean;
  /** Whether the public "Our Funds" page lists it. */
  onWebsite: boolean;
  updatedAt: string;
}

/** What is sent to add or change a fund. */
export interface FundInput {
  name: string;
  manager: string | null;
  asisaCategory: string | null;
  isin: string | null;
  shareClass: string | null;
  currency: FundCurrency;
  inceptionDate: string | null;
  mix: AssetMix;
  offshore: number | null;
  annualCost: number | null;
  factSheetDate: string | null;
  factSheetUrl: string | null;
  returns: FundReturns;
}

export const FUND_NAME_MAX = 160;
export const FUND_TEXT_MAX = 120;
/** No fund costs more than this a year; a larger number is a typing mistake. */
export const ANNUAL_COST_MAX = 10;
/** How far from 100% the asset classes may add up to, for rounding on fact sheets. */
export const MIX_TOLERANCE = 1;
export const FACT_SHEET_URL_MAX = 500;
/** No fund loses more than everything; a gain above this a year is a typing mistake. */
export const RETURN_MIN = -100;
export const RETURN_MAX = 200;
/** A fact sheet older than this many months is out of date. */
export const FACT_SHEET_STALE_MONTHS = 6;

export type FundInputErrors = Partial<Record<keyof FundInput | AssetClass | ReturnPeriod, string>>;

function text(value: unknown, max: number): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length > max) return undefined;
  return trimmed || null;
}

function percent(value: unknown, max = 100, min = 0): number | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/[%\s]/g, ''));
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return undefined;
  return Math.round(parsed * 1000) / 1000;
}

/**
 * A public https link: no other scheme, no user name or password in it, and a
 * host with a dot, so "localhost" and bare names are refused. Where the link
 * may be fetched from is checked again by whatever fetches it.
 */
function webLink(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > FACT_SHEET_URL_MAX) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return undefined;
  if (!url.hostname.includes('.')) return undefined;
  // Stored as the browser writes it (lower-case scheme and host, spaces
  // encoded): the database takes only "https://…" and 500 characters.
  return url.href.length > FACT_SHEET_URL_MAX ? undefined : url.href;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isoDate(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? undefined
    : value;
}

/** The asset classes given, added up; null when none is given. */
export function mixTotal(mix: AssetMix): number | null {
  const given = ASSET_CLASSES.map((key) => mix[key]).filter((v): v is number => v !== null);
  if (given.length === 0) return null;
  return Math.round(given.reduce((sum, v) => sum + v, 0) * 100) / 100;
}

/**
 * Reads and checks a fund as typed or sent. Returns the clean fund, or the
 * problems by field. The same rules run in the browser and the function.
 */
export function parseFundInput(
  raw: unknown,
): { ok: true; value: FundInput } | { ok: false; errors: FundInputErrors } {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawMix = (body.mix && typeof body.mix === 'object' ? body.mix : {}) as Record<
    string,
    unknown
  >;
  const errors: FundInputErrors = {};

  const name = text(body.name, FUND_NAME_MAX);
  if (name === undefined) errors.name = `Up to ${FUND_NAME_MAX} characters`;
  else if (!name || name.length < 2) errors.name = 'Give the fund’s name';

  const manager = text(body.manager, FUND_TEXT_MAX);
  if (manager === undefined) errors.manager = `Up to ${FUND_TEXT_MAX} characters`;
  const asisaCategory = text(body.asisaCategory, FUND_TEXT_MAX);
  if (asisaCategory === undefined) errors.asisaCategory = `Up to ${FUND_TEXT_MAX} characters`;

  const isinText = text(body.isin, 40);
  const isin = isinText ? normaliseIsin(isinText) : null;
  if (isinText === undefined || (isin && !isIsin(isin))) {
    errors.isin = 'An ISIN: 12 letters and digits, as on the fact sheet';
  }
  const shareClass = text(body.shareClass, SHARE_CLASS_MAX);
  if (shareClass === undefined) errors.shareClass = `Up to ${SHARE_CLASS_MAX} characters`;
  // A fund sent without a currency is a rand fund, as every fund once was.
  const currency = body.currency ?? 'ZAR';
  if (!isFundCurrency(currency)) errors.currency = 'Choose a currency';
  const inceptionDate = isoDate(body.inceptionDate);
  if (inceptionDate === undefined) errors.inceptionDate = 'A date';

  const mix = {} as AssetMix;
  for (const key of ASSET_CLASSES) {
    const value = percent(rawMix[key]);
    if (value === undefined) errors[key] = 'A percentage from 0 to 100';
    mix[key] = value ?? null;
  }
  const total = mixTotal(mix);
  if (
    total !== null &&
    Math.abs(total - 100) > MIX_TOLERANCE &&
    !ASSET_CLASSES.some((k) => errors[k])
  ) {
    errors.mix = `The asset classes add up to ${total}%, not 100%`;
  }

  const offshore = percent(body.offshore);
  if (offshore === undefined) errors.offshore = 'A percentage from 0 to 100';
  const annualCost = percent(body.annualCost, ANNUAL_COST_MAX);
  if (annualCost === undefined) errors.annualCost = `A percentage from 0 to ${ANNUAL_COST_MAX}`;
  const factSheetDate = isoDate(body.factSheetDate);
  if (factSheetDate === undefined) errors.factSheetDate = 'A date';
  const factSheetUrl = webLink(body.factSheetUrl);
  if (factSheetUrl === undefined) errors.factSheetUrl = 'A secure web link (https://)';

  const rawReturns = (
    body.returns && typeof body.returns === 'object' ? body.returns : {}
  ) as Record<string, unknown>;
  const returns = {} as FundReturns;
  for (const key of RETURN_PERIODS) {
    const value = percent(rawReturns[key], RETURN_MAX, RETURN_MIN);
    if (value === undefined) errors[key] = `A percentage from ${RETURN_MIN} to ${RETURN_MAX}`;
    returns[key] = value ?? null;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: name as string,
      manager: manager ?? null,
      asisaCategory: asisaCategory ?? null,
      isin,
      shareClass: shareClass ?? null,
      currency: currency as FundCurrency,
      inceptionDate: inceptionDate ?? null,
      mix,
      offshore: offshore ?? null,
      annualCost: annualCost ?? null,
      factSheetDate: factSheetDate ?? null,
      factSheetUrl: factSheetUrl ?? null,
      returns,
    },
  };
}

/** Clamp to the month's last day instead of rolling 31 March back to 3 March. */
export function sheetCutoff(today: Date, months: number): Date {
  const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - months + 1, 0));
  monthEnd.setUTCDate(Math.min(monthEnd.getUTCDate(), today.getUTCDate()));
  return monthEnd;
}

/** Whether a fact sheet is older than {@link FACT_SHEET_STALE_MONTHS} at `today`. */
export function isFactSheetStale(factSheetDate: string | null, today: Date = new Date()): boolean {
  if (!factSheetDate) return true;
  const sheet = new Date(`${factSheetDate}T00:00:00Z`);
  if (Number.isNaN(sheet.getTime())) return true;
  return sheet < sheetCutoff(today, FACT_SHEET_STALE_MONTHS);
}

/** Names compare without case, spacing or punctuation: "Allan Gray Balanced" = "allan-gray  balanced". */
export function fundNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
