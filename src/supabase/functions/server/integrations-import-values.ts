/**
 * Figures and dates the way providers write them.
 *
 * South African files put a space between thousands, a comma before the cents
 * and the day before the month. JavaScript's own readers know none of that:
 * "569 366,18" was stored as 56 936 618 and 12/03/2026 as 3 December. What is
 * not plainly one figure or one day is refused, so the row shows an error
 * instead of a guess.
 */
import { parseSpreadsheetDateSerial } from './integrations-spreadsheet.ts';

/** NaN when it is not one figure. A percentage has no thousands to separate. */
export function parseFigure(raw: unknown, isPercentage = false): number {
  if (typeof raw === 'number') return raw;
  let text = String(raw).replace(/ZAR|[R%\s]/gi, '');
  // Accounting negatives: (500) and 500-
  if (/^\(.+\)$|^[^-]+-$/.test(text)) text = `-${text.replace(/[()-]/g, '')}`;

  if (!isPercentage && /^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(text)) {
    text = text.replaceAll(',', ''); // 1,234,567.89
  } else if (/^-?[1-9]\d{0,2}((\.\d{3})+,\d+|(\.\d{3}){2,})$/.test(text)) {
    text = text.replaceAll('.', '').replace(',', '.'); // 1.234.567,89
  } else if (/^-?\d+,\d+$/.test(text)) {
    text = text.replace(',', '.'); // 569366,18
  }
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text) ? Number(text) : NaN;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** YYYY-MM-DD, or null for a day that is not on the calendar. */
function isoDay(year: string | number, month: string | number, day: string | number) {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const real = date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day);
  return real ? date.toISOString().slice(0, 10) : null;
}

/** The day as YYYY-MM-DD, day before month; null when it is not plainly a day. */
export function parseDay(raw: unknown): string | null {
  const text = String(raw).trim();
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const serial = parseSpreadsheetDateSerial(Number(text)); // Excel's day number
    return serial && isoDay(serial.y, serial.m, serial.d);
  }
  let m = /^(\d{4})([-/.]?)(\d{2})\2(\d{2})(?:$|[T\s])/.exec(text);
  if (m) return isoDay(m[1], m[3], m[4]);
  m = /^(\d{1,2})([-/.\s])(\d{1,2})\2(\d{4})(?:$|\s)/.exec(text);
  if (m) return isoDay(m[4], m[3], m[1]);
  m = /^(\d{1,2})[-/.\s]*([a-z]{3,9})[-/.,\s]*(\d{4})$/i.exec(text); // 15 Mar 2010
  if (m) return isoDay(m[3], monthNumber(m[2]), m[1]);
  m = /^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(text); // March 15, 2010
  return m && isoDay(m[3], monthNumber(m[1]), m[2]);
}
