/**
 * Reading a fund's fact sheet: what the model is asked to return, and the
 * checks a reading passes before its figures may replace the library's.
 *
 * The `funds` function reads the fact sheet (`funds/fact-sheet-reader.ts`)
 * and runs `checkReading`; the admin's form shows what it found. Shared, so it
 * imports only the fund model. See docs/architecture/fund-library.md.
 */
import {
  ANNUAL_COST_MAX,
  ASSET_CLASSES,
  ASSET_CLASS_LABEL,
  RETURN_PERIODS,
  RETURN_PERIOD_LABEL,
  fundNameKey,
  MIX_TOLERANCE,
  mixTotal,
  parseFundInput,
  type AssetMix,
  type Fund,
  type FundInput,
  type FundInputErrors,
  type FundReturns,
} from './fund.ts';
import {
  FUND_CURRENCIES,
  FUND_CURRENCY_LABEL,
  isIsin,
  normaliseIsin,
  SHARE_CLASS_MAX,
  type FundCurrency,
} from './identity.ts';

/** What the model reads off a fact sheet. Null wherever the sheet does not say. */
export interface FactSheetReading {
  fundName: string | null;
  /** The date the figures are at (YYYY-MM-DD). */
  factSheetDate: string | null;
  /** The ISIN, class, currency and start date of the class the figures are for. */
  isin: string | null;
  shareClass: string | null;
  currency: FundCurrency | null;
  inceptionDate: string | null;
  mix: AssetMix;
  offshore: number | null;
  annualCost: number | null;
  returns: FundReturns;
}

const NUMBER_OR_NULL = { type: ['number', 'null'] };

function numbersFor(keys: readonly string[], description: string) {
  return {
    type: 'object',
    description,
    additionalProperties: false,
    required: [...keys],
    properties: Object.fromEntries(keys.map((key) => [key, NUMBER_OR_NULL])),
  };
}

/** The structured output the model must return (OpenAI strict JSON schema). */
export const FACT_SHEET_SCHEMA = {
  name: 'fund_fact_sheet',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'fundName',
      'factSheetDate',
      'isin',
      'shareClass',
      'currency',
      'inceptionDate',
      'mix',
      'offshore',
      'annualCost',
      'returns',
    ],
    properties: {
      fundName: { type: ['string', 'null'], description: 'The fund’s name as the sheet gives it.' },
      factSheetDate: {
        type: ['string', 'null'],
        description:
          'The last day of the period the returns run to, as YYYY-MM-DD: usually a month end, given as “as at”. Not the day the sheet was published or printed.',
      },
      isin: {
        type: ['string', 'null'],
        description: 'The ISIN of the class the figures are for: 12 letters and digits.',
      },
      shareClass: {
        type: ['string', 'null'],
        description: 'That class as the sheet writes it, without the word "class": A, B1, R.',
      },
      currency: {
        type: ['string', 'null'],
        enum: [...FUND_CURRENCIES, null],
        description: 'The currency the fund is priced in, not the currency it invests in.',
      },
      inceptionDate: {
        type: ['string', 'null'],
        description:
          'The date the since-inception return in returns.si starts from, as YYYY-MM-DD. Where the sheet gives a start date for the fund and another for the class, the one that return is measured from. The first of the month if the sheet gives only the month.',
      },
      mix: numbersFor(
        ASSET_CLASSES,
        'Asset allocation in percent, adding up to 100. Count offshore holdings in their class: where the sheet has a local and a foreign line for a class, give the two added up. Listed property goes in property, inflation-linked bonds in bonds. Every other line, such as hedged equities, commodities and preference shares, goes in other.',
      ),
      offshore: {
        ...NUMBER_OR_NULL,
        description: 'Share held outside South Africa, in percent, across all classes.',
      },
      annualCost: {
        ...NUMBER_OR_NULL,
        description:
          'Total investment charge (TIC) in percent a year; the TER if no TIC is given. Where the sheet gives one-year and three-year figures, the three-year one.',
      },
      returns: numbersFor(
        RETURN_PERIODS,
        'Returns after fees in percent: y1 over one year; y3, y5, y10 and si (since inception) a year on average. Where the sheet gives si since the fund’s start and since the class’s, the class’s.',
      ),
    },
  },
};

/**
 * Words that say what kind of vehicle or share class a fund is, not which fund
 * it is: "Fund", "Index", "(RF)", "Class A1".
 */
const FILLER = new Set(['fund', 'the', 'class', 'unit', 'trust', 'of', 'and', 'index', 'rf']);
/** A share class letter, with or without its number: "A", "B2", "R". */
const CLASS_MARK = /^[a-z][0-9]?$/;

/** Words for the currency a class is priced in: "USD Hedged", "(Yen)". */
const CURRENCY_WORDS = new Set(
  'usd us dollar eur euro gbp sterling jpy yen zar rand aud chf hedged unhedged'.split(' '),
);

function nameWords(name: string, sameIsin: boolean): Set<string> {
  return new Set(
    fundNameKey(name)
      .split(' ')
      .filter((word) => word && !FILLER.has(word) && !CLASS_MARK.test(word))
      .filter((word) => !(sameIsin && CURRENCY_WORDS.has(word))),
  );
}

/**
 * Whether a fact sheet's fund name is this fund: the same telling words, in
 * any order. "Allan Gray Balanced" is "Allan Gray Balanced Fund (RF) Class
 * A1"; "Coronation Balanced" is not "Coronation Balanced Plus", because a word
 * one name has and the other lacks names a different strategy.
 *
 * With the same ISIN on both sides (`sameIsin`) the class is settled, so
 * wording about its currency is passed over too. The strategy's words still
 * count: the reader is told which ISIN to look for, so an ISIN alone proves
 * less than it seems to.
 */
export function namesAgree(ours: string, theirs: string, sameIsin = false): boolean {
  const a = nameWords(ours, sameIsin);
  const b = nameWords(theirs, sameIsin);
  if (a.size === 0 || a.size !== b.size) return false;
  return [...a].every((word) => b.has(word));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "30 Nov 2026" from "2026-11-30". */
export function dayLabel(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''} ${year}`;
}

const FIELD_LABEL: Partial<Record<keyof FundInputErrors, string>> = {
  ...ASSET_CLASS_LABEL,
  offshore: 'Offshore',
  annualCost: 'Annual cost',
  factSheetDate: 'Fact sheet date',
  isin: 'ISIN',
  shareClass: 'Share class',
  inceptionDate: 'Inception date',
  ...Object.fromEntries(RETURN_PERIODS.map((k) => [k, `${RETURN_PERIOD_LABEL[k]} return`])),
};

function problemText(key: string, message: string): string {
  const label = FIELD_LABEL[key as keyof FundInputErrors];
  if (!label) return `${message}.`;
  return `${label}: ${message.charAt(0).toLowerCase()}${message.slice(1)}.`;
}

/** What POST /funds/library/:id/read-fact-sheet answers. */
export interface FactSheetAnswer extends CheckedReading {
  reading: FactSheetReading;
  /** Where the sheet was finally served from. */
  sourceUrl: string;
}

/** A real calendar day as YYYY-MM-DD, or null. */
function isoDay(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}

/** How many days before its month's end a sheet's date may be and still be the month's last working day. */
const MONTH_END_SLACK = 4;

function daysToMonthEnd(iso: string): number {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate() - day;
}

/** The longest period, in years, that a return covers but the time from `start` to `end` does not. */
function longerThanLife(returns: FundReturns, start: string, end: string): number | null {
  const covered = ([10, 5, 3, 1] as const).find((years) => returns[`y${years}`] !== null);
  if (!covered) return null;
  const from = new Date(`${start}T00:00:00Z`);
  from.setUTCFullYear(from.getUTCFullYear() + covered);
  // A class that began on the 1st has its full years at a month end, a day short.
  from.setUTCDate(from.getUTCDate() - 31);
  return from.toISOString().slice(0, 10) > end ? covered : null;
}

export interface CheckedReading {
  /** The fund as it would be saved; null when any problem stands. */
  input: FundInput | null;
  problems: string[];
  /** What was left as the library has it, for a person to look at. */
  notes: string[];
}

const pctText = (value: number) => `${Number(value.toFixed(3))}%`;

/** "Class A", "a class" and "A" are one class: "A". */
export const classCode = (value: string | null): string =>
  (value ?? '')
    .toUpperCase()
    .replace(/\bCLASS\b/g, '')
    .replace(/[^A-Z0-9]/g, '');

/** Why a sheet is not this fund's: another fund, share class or currency. Empty when it is. */
export function sheetIdentityProblems(fund: Fund, reading: FactSheetReading): string[] {
  const problems: string[] = [];
  const readIsin = reading.isin ? normaliseIsin(reading.isin) : '';
  const sameIsin = isIsin(readIsin) && readIsin === fund.isin;

  if (!reading.fundName?.trim()) problems.push('The fact sheet does not name the fund.');
  else if (!namesAgree(fund.name, reading.fundName, sameIsin)) {
    problems.push(`The fact sheet is for “${reading.fundName.trim()}”, not this fund.`);
  }
  if (fund.isin && isIsin(readIsin) && readIsin !== fund.isin) {
    problems.push(
      `The fact sheet is for ISIN ${readIsin}, another share class; the library has ${fund.isin}.`,
    );
  }
  // With an ISIN missing on either side, the class is all that tells the two apart.
  const readClass = classCode(reading.shareClass);
  const savedClass = classCode(fund.shareClass);
  const isinsCompared = fund.isin !== null && isIsin(readIsin);
  if (!isinsCompared && readClass && savedClass && readClass !== savedClass) {
    problems.push(`The fact sheet is for class ${readClass}; the library has class ${savedClass}.`);
  }
  if (reading.currency && reading.currency !== fund.currency) {
    problems.push(
      `The fact sheet is in ${FUND_CURRENCY_LABEL[reading.currency]}; the library has this fund in ${FUND_CURRENCY_LABEL[fund.currency]}.`,
    );
  }
  return problems;
}

/**
 * The checks a reading passes before its figures replace the fund's: it is
 * this fund's sheet, it is dated, the date is not after `today` and is newer
 * than the library's, and the figures pass the library's own rules. The
 * fund's name, manager, category and link are kept as the library has them;
 * its ISIN, class and inception date are filled in where the library has none.
 *
 * Asset classes that do not add up, or lie outside 0 to 100%, are left as the
 * library has them, with a note, rather than holding back figures that are
 * right; so is a cost outside what the library takes.
 *
 * A sheet for another share class is refused by its ISIN, and one priced in
 * another currency by that: its returns would be another fund's.
 */
export function checkReading(fund: Fund, reading: FactSheetReading, today: Date): CheckedReading {
  const problems = sheetIdentityProblems(fund, reading);
  const readIsin = reading.isin ? normaliseIsin(reading.isin) : '';

  const date = reading.factSheetDate;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    problems.push('The fact sheet’s date could not be read.');
  } else if (date > today.toISOString().slice(0, 10)) {
    problems.push(`The fact sheet is dated ${dayLabel(date)}, after today.`);
  } else if (fund.factSheetDate && date === fund.factSheetDate) {
    problems.push(`The library already has the fact sheet dated ${dayLabel(date)}.`);
  } else if (fund.factSheetDate && date < fund.factSheetDate) {
    problems.push(
      `The fact sheet is dated ${dayLabel(date)}, older than the library’s ${dayLabel(fund.factSheetDate)}.`,
    );
  }

  const notes: string[] = [];
  const total = mixTotal(reading.mix);
  // A fund that has borrowed or used futures can show cash under 0% or equity over 100%.
  const outside = ASSET_CLASSES.find((key) => {
    const value = reading.mix[key];
    return value !== null && (value < 0 || value > 100);
  });
  const addsUp = total === null || Math.abs(total - 100) <= MIX_TOLERANCE;
  if (outside) {
    notes.push(
      `The fact sheet gives ${pctText(reading.mix[outside] ?? 0)} for ${ASSET_CLASS_LABEL[outside].toLowerCase()}, so the asset mix was not changed.`,
    );
  } else if (!addsUp) {
    notes.push(
      `The asset classes on the fact sheet were read as ${pctText(total ?? 0)}, not 100%, so the asset mix was not changed.`,
    );
  }
  const useMix = addsUp && !outside;
  const cost = reading.annualCost;
  const useCost = cost === null || (cost >= 0 && cost <= ANNUAL_COST_MAX);
  // A fund that is paying performance fees back can cost less than nothing for a while.
  if (!useCost) {
    notes.push(
      `The fact sheet gives an annual cost of ${pctText(cost)}, outside 0% to ${ANNUAL_COST_MAX}%, so the cost was not changed.`,
    );
  }

  // A month's last working day can be a few days before its end; a day further
  // in is when the sheet was published, not where its figures stop.
  if (date && isoDay(date) && daysToMonthEnd(date) > MONTH_END_SLACK) {
    notes.push(
      `The fact sheet was read as dated ${dayLabel(date)}, inside a month. Check that its figures run to that day.`,
    );
  }
  // Returns from before the class began are the fund's, and so is its return
  // since inception: the class's start date would be the wrong one beside it.
  let started = isoDay(reading.inceptionDate);
  const tooLong = started && date ? longerThanLife(reading.returns, started, date) : null;
  if (!fund.inceptionDate && started && tooLong) {
    notes.push(
      `The fact sheet gives a ${tooLong}-year return but was read as starting on ${dayLabel(started)}, so the inception date was left out.`,
    );
    started = null;
  }

  const parsed = parseFundInput({
    name: fund.name,
    manager: fund.manager,
    asisaCategory: fund.asisaCategory,
    // A misread ISIN is left out rather than failing figures that are right.
    isin: fund.isin ?? (isIsin(readIsin) ? readIsin : null),
    shareClass: fund.shareClass ?? reading.shareClass?.slice(0, SHARE_CLASS_MAX) ?? null,
    currency: fund.currency,
    inceptionDate: fund.inceptionDate ?? started,
    mix: useMix ? reading.mix : fund.mix,
    offshore: useMix ? reading.offshore : fund.offshore,
    annualCost: useCost ? cost : fund.annualCost,
    factSheetDate: date,
    factSheetUrl: fund.factSheetUrl,
    returns: reading.returns,
  });
  if (!parsed.ok) {
    for (const [key, message] of Object.entries(parsed.errors)) {
      // The date's own problem is named above, in words that say more.
      if (key !== 'factSheetDate' && message) problems.push(problemText(key, message));
    }
  }

  return { input: problems.length === 0 && parsed.ok ? parsed.value : null, problems, notes };
}

/** A cost that moves more than this in a month is held for an admin, in percentage points. */
export const UNATTENDED_COST_JUMP = 0.5;
/** An asset class that moves more than this in a month is held for an admin, in points. */
export const UNATTENDED_CLASS_JUMP = 25;

/** A since-inception return that moves more than this in a month is another class's, or misread. */
export const UNATTENDED_SI_JUMP = 5;

/**
 * What looks like a misread in figures that passed `checkReading`: a figure
 * the library has that the sheet did not give, a cost that moves more than
 * UNATTENDED_COST_JUMP, an asset class that moves more than
 * UNATTENDED_CLASS_JUMP, or a since-inception return that moves more than
 * UNATTENDED_SI_JUMP. The owner is shown these beside the figures, and such
 * figures are never approved with the rest in one go.
 */
export function unattendedProblems(fund: Fund, input: FundInput): string[] {
  const problems: string[] = [];
  const dropped = (label: string, had: number | null, now: number | null) => {
    if (had !== null && now === null) {
      problems.push(`The fact sheet gave no ${label}; the library has ${pctText(had)}.`);
    }
  };
  for (const key of ASSET_CLASSES) {
    dropped(`${ASSET_CLASS_LABEL[key].toLowerCase()} figure`, fund.mix[key], input.mix[key]);
  }
  dropped('offshore share', fund.offshore, input.offshore);
  dropped('annual cost', fund.annualCost, input.annualCost);
  for (const key of RETURN_PERIODS) {
    dropped(
      `${RETURN_PERIOD_LABEL[key].toLowerCase()} return`,
      fund.returns[key],
      input.returns[key],
    );
  }

  for (const key of ASSET_CLASSES) {
    const had = fund.mix[key];
    const now = input.mix[key];
    if (had !== null && now !== null && Math.abs(now - had) > UNATTENDED_CLASS_JUMP) {
      problems.push(`${ASSET_CLASS_LABEL[key]} moved from ${pctText(had)} to ${pctText(now)}.`);
    }
  }
  if (
    fund.annualCost !== null &&
    input.annualCost !== null &&
    Math.abs(input.annualCost - fund.annualCost) > UNATTENDED_COST_JUMP
  ) {
    problems.push(
      `The annual cost moved from ${pctText(fund.annualCost)} to ${pctText(input.annualCost)}.`,
    );
  }
  const si = { had: fund.returns.si, now: input.returns.si };
  if (si.had !== null && si.now !== null && Math.abs(si.now - si.had) > UNATTENDED_SI_JUMP) {
    problems.push(
      `The return since inception moved from ${pctText(si.had)} to ${pctText(si.now)}.`,
    );
  }
  return problems;
}
