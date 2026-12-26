/**
 * Fund figures pasted from Claude or ChatGPT: the request to give it, and
 * reading its reply. The reply is a table, one line a fund, with the columns
 * the request names; commas, tabs or a Markdown table all read.
 *
 * Reading only splits the text into figures. `checkReading`
 * (`factSheet.ts`) then holds them to the same checks as a fact sheet the
 * monthly refresh read, and the owner approves them.
 *
 * See docs/architecture/fund-library.md, "Adding figures by hand".
 */
import type { FactSheetReading } from './factSheet.ts';
import { ASSET_CLASSES, fundNameKey, type AssetMix, type Fund } from './fund.ts';
import { isIsin, normaliseIsin } from './identity.ts';

/** More lines than a library has funds is not a reply to the request. */
export const PASTED_ROWS_MAX = 300;

const COLUMNS = [
  'fund',
  'isin',
  'sheet_date',
  'sheet_link',
  'return_1y',
  'return_3y',
  'return_5y',
  'return_10y',
  'return_since_inception',
  'inception_date',
  'annual_fee',
  'equity',
  'bonds',
  'property',
  'cash',
  'other',
  'offshore',
] as const;
type Column = (typeof COLUMNS)[number];

/** Funds one request lists: more than this and a chat starts to skip some. */
export const REQUEST_FUNDS = 50;

/** The request to give Claude or ChatGPT, listing these funds. */
export function figuresRequest(funds: readonly Fund[]): string {
  const list = funds.map((fund) =>
    [
      `"${fund.name.replace(/"/g, '')}"`,
      fund.isin ?? '',
      fund.shareClass ?? '',
      fund.factSheetDate ?? '',
      fund.factSheetUrl ?? '',
    ].join(', '),
  );
  return `Update the funds below from each manager's newest fact sheet (also called a minimum disclosure document).

Use only the manager's own website or PDF. Match the fund name and the share class exactly. Never estimate: leave a figure empty if the sheet does not give it. If a link no longer works, find the new one.

Reply with one CSV table in a code block, one line for each fund, and these columns:
${COLUMNS.join(', ')}

- sheet_date is the date the figures are for and inception_date is when the share class started, both as YYYY-MM-DD.
- sheet_link is the https address of the PDF itself.
- Returns are after fees, in percent. Beyond one year they are a year on average.
- annual_fee is the total investment charge (TIC) in percent, or the total expense ratio if there is no TIC.
- equity, bonds, property, cash and other are percentages that add up to 100. offshore is the share held outside South Africa.
- Leave out a fund whose newest sheet is still the one listed.
- Put a value that contains a comma in double quotes.

fund, isin, share class, last sheet, link
${list.join('\n')}`;
}

export interface PastedRow {
  /** Its line in the text, from 1. */
  line: number;
  fund: string | null;
  isin: string | null;
  sheetLink: string | null;
  reading: Omit<FactSheetReading, 'mix' | 'offshore'>;
  /** Null when the table gives no asset mix, so the fund keeps its own. */
  mix: AssetMix | null;
  offshore: number | null;
}

/** One line of a table, split at its delimiter, with quoted values kept whole. */
function cells(line: string, delimiter: string): string[] {
  if (delimiter === '|') {
    return line
      .replace(/^\s*\||\|\s*$/g, '')
      .split('|')
      .map((cell) => cell.trim());
  }
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      out.push(cell.trim());
      cell = '';
    } else cell += char;
  }
  out.push(cell.trim());
  return out;
}

const columnName = (cell: string) =>
  cell
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

const EMPTY = new Set(['', '-', '–', '—', 'n/a', 'na', 'null', 'none']);

/** The figure in a cell; null for an empty one, undefined for one that is not a number. */
function figure(cell: string): number | null | undefined {
  if (EMPTY.has(cell.toLowerCase())) return null;
  const cleaned = cell.replace(/[%\s]/g, '').replace('−', '-');
  return /^[+-]?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : undefined;
}

export interface PastedFigures {
  rows: PastedRow[];
  refused: Array<{ line: number; fund: string; reason: string }>;
}

/** Reads the table in a reply. Text around it, and code fences, are passed over. */
export function parsePastedFigures(text: string): PastedFigures {
  const lines = text.split(/\r?\n/);
  let header: string[] = [];
  let delimiter = ',';
  const headerAt = lines.findIndex((line) => {
    delimiter = line.includes('|') ? '|' : line.includes('\t') ? '\t' : ',';
    header = cells(line, delimiter).map(columnName);
    return header.includes('sheet_date') && (header.includes('isin') || header.includes('fund'));
  });
  if (headerAt < 0) {
    return {
      rows: [],
      refused: [{ line: 1, fund: '', reason: 'No table with a sheet_date and an isin column.' }],
    };
  }

  const rows: PastedRow[] = [];
  const refused: PastedFigures['refused'] = [];
  for (let i = headerAt + 1; i < lines.length; i += 1) {
    const raw = lines[i];
    if (!raw.includes(delimiter)) {
      // The first line that is no row ends the table: a fence, or a sentence.
      if (rows.length + refused.length > 0) break;
      continue;
    }
    // A Markdown table's rule under its heading.
    if (/^[\s|:-]+$/.test(raw)) continue;
    const line = i + 1;
    if (rows.length + refused.length >= PASTED_ROWS_MAX) {
      refused.push({ line, fund: '', reason: `Paste at most ${PASTED_ROWS_MAX} funds at a time.` });
      break;
    }
    const values = cells(raw, delimiter);
    const at = (column: Column): string => {
      const index = header.indexOf(column);
      return index < 0 ? '' : (values[index] ?? '').trim();
    };
    const textAt = (column: Column) => (EMPTY.has(at(column).toLowerCase()) ? null : at(column));
    const fund = textAt('fund');
    const isin = textAt('isin') ? normaliseIsin(at('isin')) : null;
    const label = fund ?? isin ?? '';

    // A value with an unquoted comma moves every figure after it one column on.
    if (values.length !== header.length) {
      refused.push({
        line,
        fund: label,
        reason: `The line has ${values.length} values for ${header.length} columns.`,
      });
      continue;
    }
    const wrong: string[] = [];
    const num = (column: Column): number | null => {
      const value = figure(at(column));
      if (value === undefined) wrong.push(`${column} is “${at(column).slice(0, 40)}”`);
      return value ?? null;
    };
    const mix = {} as AssetMix;
    for (const key of ASSET_CLASSES) mix[key] = num(key);
    const row: PastedRow = {
      line,
      fund,
      isin,
      sheetLink: textAt('sheet_link'),
      reading: {
        fundName: fund,
        factSheetDate: textAt('sheet_date'),
        isin,
        shareClass: null,
        currency: null,
        inceptionDate: textAt('inception_date'),
        annualCost: num('annual_fee'),
        returns: {
          y1: num('return_1y'),
          y3: num('return_3y'),
          y5: num('return_5y'),
          y10: num('return_10y'),
          si: num('return_since_inception'),
        },
      },
      mix: ASSET_CLASSES.some((key) => mix[key] !== null) ? mix : null,
      offshore: num('offshore'),
    };
    if (wrong.length > 0) {
      refused.push({ line, fund: label, reason: `Not a number: ${wrong.join(', ')}.` });
    } else rows.push(row);
  }
  if (rows.length + refused.length === 0) {
    refused.push({ line: headerAt + 1, fund: '', reason: 'The table has no funds in it.' });
  }
  return { rows, refused };
}

/** The library, to look funds up in: it may hold thousands, and a reply hundreds of lines. */
export interface FundIndex {
  byIsin: ReadonlyMap<string, Fund>;
  byName: ReadonlyMap<string, Fund>;
}

export const fundIndex = (funds: readonly Fund[]): FundIndex => ({
  byIsin: new Map(funds.flatMap((fund) => (fund.isin ? [[fund.isin, fund] as const] : []))),
  byName: new Map(funds.map((fund) => [fundNameKey(fund.name), fund])),
});

/** The fund a pasted line is about: by ISIN, or by name where the fund has none. */
export function fundForRow(funds: FundIndex, row: PastedRow): Fund | { reason: string } {
  if (row.isin && !isIsin(row.isin)) return { reason: `${row.isin} is not an ISIN.` };
  const found =
    (row.isin && funds.byIsin.get(row.isin)) ||
    (row.fund && funds.byName.get(fundNameKey(row.fund)));
  return found || { reason: 'Not in the fund library.' };
}

/** The reading a pasted line stands for; what it leaves out of the mix, the fund keeps. */
export function readingForRow(fund: Fund, row: PastedRow): FactSheetReading {
  return {
    ...row.reading,
    // Matched by its ISIN, a line that names no fund is still this fund's.
    fundName: row.fund ?? fund.name,
    mix: row.mix ?? fund.mix,
    offshore: row.offshore ?? (row.mix ? null : fund.offshore),
  };
}
