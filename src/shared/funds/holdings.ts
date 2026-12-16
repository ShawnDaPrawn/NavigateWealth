/**
 * The funds a policy holds, and what they add up to.
 *
 * A `fund_table` field stores {@link FundHoldings} on `policy.data[fieldId]`:
 * the date the values are at, and one row per fund with its value and its
 * share of new contributions. A row names a fund in the fund library by id
 * (`fundId`) and keeps the fund's name, so a policy still reads if the fund
 * is archived or the library cannot be reached. A fund not in the library has
 * no id; it is shown, but left out of the look-through.
 *
 * The asset mix and cost are never stored on the policy: they come from the
 * fund library ({@link lookThrough}), so a new fact sheet updates every
 * policy that holds the fund. Shared by the admin and the Edge Function, so
 * it imports only the fund model.
 */
import { ASSET_CLASSES, fundNameKey, type AssetMix, type Fund } from './fund.ts';

export const FUND_TABLE_TYPE = 'fund_table';

export interface FundHolding {
  /** The fund in the library; null for a fund that is not in it. */
  fundId: string | null;
  /** The fund's name when the row was saved. */
  name: string;
  /** Rand value at {@link FundHoldings.asAt}. */
  value: number | null;
  /** Share of new contributions going to this fund, in percent. */
  contribution: number | null;
  /** Units held, when the structure captures units (a field setting). */
  units?: number | null;
  /** Rand price of one unit at {@link FundHoldings.asAt}. */
  unitPrice?: number | null;
}

export interface FundHoldings {
  /** The date the values are at (YYYY-MM-DD). */
  asAt: string | null;
  holdings: FundHolding[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/[R%\s,]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function holdingFrom(value: unknown): FundHolding | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const fundId =
    typeof record.fundId === 'string' && record.fundId.trim() ? record.fundId.trim() : null;
  const holding: FundHolding = {
    fundId,
    name,
    value: num(record.value),
    contribution: num(record.contribution),
  };
  // Units are kept only when given, so a row saved without them reads as it was.
  const units = num(record.units);
  const unitPrice = num(record.unitPrice);
  if (units !== null) holding.units = units;
  if (unitPrice !== null) holding.unitPrice = unitPrice;
  const blank = holding.value === null && holding.contribution === null;
  if (!name && !fundId && blank && units === null && unitPrice === null) return null;
  return holding;
}

/** Units times the unit price, to the cent; null unless both are given. */
export function unitsValue(holding: Pick<FundHolding, 'units' | 'unitPrice'>): number | null {
  const { units, unitPrice } = holding;
  if (units === null || units === undefined || unitPrice === null || unitPrice === undefined) {
    return null;
  }
  return Math.round(units * unitPrice * 100) / 100;
}

/** Whether a value has the shape a `fund_table` field saves. */
export function isFundHoldings(value: unknown): value is FundHoldings {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Array.isArray((value as { holdings?: unknown }).holdings)
  );
}

/**
 * Reads a `fund_table` value: the object the form saves, or its JSON (a
 * spreadsheet exported and read back). Blank rows are dropped. Anything else
 * reads as no funds.
 */
export function parseFundHoldings(value: unknown): FundHoldings {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { asAt: null, holdings: [] };
    }
  }
  if (!isFundHoldings(raw)) return { asAt: null, holdings: [] };
  const asAt = typeof raw.asAt === 'string' && ISO_DATE.test(raw.asAt) ? raw.asAt : null;
  return {
    asAt,
    holdings: raw.holdings.map(holdingFrom).filter((h): h is FundHolding => h !== null),
  };
}

export function hasFundHoldings(value: unknown): boolean {
  return parseFundHoldings(value).holdings.length > 0;
}

/** The values added up; null when no row gives one. */
export function holdingsTotal(holdings: FundHolding[]): number | null {
  const given = holdings.map((h) => h.value).filter((v): v is number => v !== null);
  return given.length === 0 ? null : given.reduce((sum, v) => sum + v, 0);
}

/** The contribution shares added up; null when no row gives one. */
export function contributionTotal(holdings: FundHolding[]): number | null {
  const given = holdings.map((h) => h.contribution).filter((v): v is number => v !== null);
  return given.length === 0 ? null : Math.round(given.reduce((s, v) => s + v, 0) * 100) / 100;
}

/** Each row's share of the policy, in percent, from its value; null without one. */
export function holdingShare(holding: FundHolding, total: number | null): number | null {
  if (holding.value === null || !total) return null;
  return (holding.value / total) * 100;
}

export interface LookThrough {
  mix: AssetMix;
  offshore: number | null;
  /** Weighted annual cost, in percent. */
  annualCost: number | null;
  /**
   * The share of the value whose mix the library knows, in percent. Below
   * 100 when a fund is not in the library or its fact sheet gives no mix.
   */
  coverage: number;
}

/**
 * The asset mix, offshore share and annual cost of money spread over funds,
 * each fund weighted by its value. A fund the library has no figure for is
 * left out of that figure, and the others are re-weighted among themselves;
 * `coverage` says how much of the value the mix stands for.
 */
export function lookThrough(
  holdings: FundHolding[],
  library: ReadonlyMap<string, Fund>,
): LookThrough | null {
  const weighted = holdings
    .map((h) => ({ value: h.value ?? 0, fund: h.fundId ? library.get(h.fundId) : undefined }))
    .filter((w) => w.value > 0);
  const total = weighted.reduce((sum, w) => sum + w.value, 0);
  if (total <= 0) return null;

  const average = (pick: (fund: Fund) => number | null) => {
    let weight = 0;
    let sum = 0;
    for (const w of weighted) {
      const figure = w.fund ? pick(w.fund) : null;
      if (figure === null) continue;
      weight += w.value;
      sum += w.value * figure;
    }
    return { value: weight > 0 ? sum / weight : null, weight };
  };

  // The mix: only funds that give one, scaled to 100% among themselves.
  const withMix = weighted.filter(
    (w) => w.fund && ASSET_CLASSES.some((key) => w.fund!.mix[key] !== null),
  );
  const mixWeight = withMix.reduce((sum, w) => sum + w.value, 0);
  const mix = {} as AssetMix;
  for (const key of ASSET_CLASSES) {
    mix[key] =
      mixWeight > 0
        ? withMix.reduce((sum, w) => sum + w.value * (w.fund!.mix[key] ?? 0), 0) / mixWeight
        : null;
  }

  return {
    mix,
    offshore: average((fund) => fund.offshore).value,
    annualCost: average((fund) => fund.annualCost).value,
    coverage: (mixWeight / total) * 100,
  };
}

export interface CombinedHoldings {
  /** One row per fund, largest value first, with contributions left out. */
  holdings: FundHolding[];
  /** How many of the values given hold at least one fund. */
  policies: number;
  /** The earliest and latest dates the values are at; null when none gives one. */
  from: string | null;
  to: string | null;
}

/**
 * The funds of several policies taken together, for a group of policies
 * ("Where this money is invested"). The same fund held in two policies is one
 * row with the values added: matched by its library id, or by its name when it
 * is not in the library. Each value is a `fund_table` value; a policy with
 * several such fields passes each of them.
 */
export function combineHoldings(values: unknown[][]): CombinedHoldings {
  const rows = new Map<string, FundHolding>();
  const dates: string[] = [];
  let policies = 0;
  for (const policyValues of values) {
    let holds = false;
    for (const value of policyValues) {
      const { asAt, holdings } = parseFundHoldings(value);
      if (holdings.length === 0) continue;
      holds = true;
      if (asAt) dates.push(asAt);
      for (const holding of holdings) {
        const key = holding.fundId ? `id:${holding.fundId}` : `name:${fundNameKey(holding.name)}`;
        const row = rows.get(key);
        if (!row) {
          rows.set(key, { ...holding, contribution: null });
        } else if (holding.value !== null) {
          row.value = (row.value ?? 0) + holding.value;
        }
      }
    }
    if (holds) policies += 1;
  }
  dates.sort();
  return {
    holdings: [...rows.values()].sort((a, b) => (b.value ?? -1) - (a.value ?? -1)),
    policies,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
  };
}

/** One line for a list of funds: "3 funds: Allan Gray Balanced, Coronation …". */
export function formatFundHoldingsText(value: unknown): string {
  const { holdings } = parseFundHoldings(value);
  if (holdings.length === 0) return '';
  const names = holdings.map((h) => h.name || 'Unnamed fund').join(', ');
  return `${holdings.length} ${holdings.length === 1 ? 'fund' : 'funds'}: ${names}`;
}
