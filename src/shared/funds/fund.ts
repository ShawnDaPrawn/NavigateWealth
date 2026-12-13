/**
 * A fund in the fund library: what it is (name, manager, ASISA category),
 * what it holds (its asset mix and how much is offshore) and what it costs
 * (its annual cost), from its latest fact sheet.
 *
 * Shared by the admin and the `funds` Edge Function, so it imports nothing.
 * The library is the table `public.funds` (migration `..._fund_library.sql`);
 * see docs/architecture/fund-library.md.
 */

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

export interface Fund {
  id: string;
  name: string;
  manager: string | null;
  asisaCategory: string | null;
  mix: AssetMix;
  /** Share held offshore, in percent. Across the classes, not one of them. */
  offshore: number | null;
  /** Total annual cost (TIC, or TER where no TIC is published), in percent. */
  annualCost: number | null;
  /** The date of the fact sheet these figures come from (YYYY-MM-DD). */
  factSheetDate: string | null;
  archived: boolean;
  updatedAt: string;
}

/** What is sent to add or change a fund. */
export interface FundInput {
  name: string;
  manager: string | null;
  asisaCategory: string | null;
  mix: AssetMix;
  offshore: number | null;
  annualCost: number | null;
  factSheetDate: string | null;
}

export const FUND_NAME_MAX = 160;
export const FUND_TEXT_MAX = 120;
/** No fund costs more than this a year; a larger number is a typing mistake. */
export const ANNUAL_COST_MAX = 10;
/** How far from 100% the asset classes may add up to, for rounding on fact sheets. */
export const MIX_TOLERANCE = 1;
/** A fact sheet older than this many months is out of date. */
export const FACT_SHEET_STALE_MONTHS = 6;

export type FundInputErrors = Partial<Record<keyof FundInput | AssetClass, string>>;

function text(value: unknown, max: number): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length > max) return undefined;
  return trimmed || null;
}

function percent(value: unknown, max = 100): number | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/[%\s]/g, ''));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) return undefined;
  return Math.round(parsed * 1000) / 1000;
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

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: name as string,
      manager: manager ?? null,
      asisaCategory: asisaCategory ?? null,
      mix,
      offshore: offshore ?? null,
      annualCost: annualCost ?? null,
      factSheetDate: factSheetDate ?? null,
    },
  };
}

/** Whether a fact sheet is older than {@link FACT_SHEET_STALE_MONTHS} at `today`. */
export function isFactSheetStale(factSheetDate: string | null, today: Date = new Date()): boolean {
  if (!factSheetDate) return true;
  const sheet = new Date(`${factSheetDate}T00:00:00Z`);
  if (Number.isNaN(sheet.getTime())) return true;
  const limit = new Date(
    Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth() - FACT_SHEET_STALE_MONTHS,
      today.getUTCDate(),
    ),
  );
  return sheet < limit;
}

/** Names compare without case, spacing or punctuation: "Allan Gray Balanced" = "allan-gray  balanced". */
export function fundNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
