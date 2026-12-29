// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  SA_TIME,
  formatNumber,
  formatCurrency,
  formatCurrencyCompact,
  formatPercentage,
  formatDate,
  formatTime,
  formatDateTime,
  formatDay,
  formatDayTime,
  formatFileSize,
  midSentence,
  formatRand,
} from '../format';

describe('formatNumber', () => {
  it('adds comma thousands separators', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(1000)).toBe('1,000');
    expect(formatNumber(999)).toBe('999');
  });
  it('preserves a decimal part and handles negatives + NaN', () => {
    expect(formatNumber(1234.56)).toBe('1,234.56');
    expect(formatNumber(-12345)).toBe('-12,345');
    expect(formatNumber(NaN)).toBe('0');
    expect(formatNumber(0)).toBe('0');
  });
});

describe('formatCurrency', () => {
  it('formats ZAR with the R symbol, commas and 2 decimals', () => {
    expect(formatCurrency(1234567.5)).toBe('R1,234,567.50');
    expect(formatCurrency(0)).toBe('R0.00');
    expect(formatCurrency(99.9)).toBe('R99.90');
  });
  it('handles negatives, NaN and a non-ZAR currency code', () => {
    expect(formatCurrency(-2500)).toBe('-R2,500.00');
    expect(formatCurrency(NaN)).toBe('R0.00');
    expect(formatCurrency(1000, 'USD')).toBe('USD1,000.00');
  });
});

describe('formatCurrencyCompact', () => {
  it('compacts into K / M / B with one decimal', () => {
    expect(formatCurrencyCompact(1500)).toBe('R1.5K');
    expect(formatCurrencyCompact(3_400_000)).toBe('R3.4M');
    expect(formatCurrencyCompact(5_600_000_000)).toBe('R5.6B');
    expect(formatCurrencyCompact(950)).toBe('R950');
  });
  it('handles negatives', () => {
    expect(formatCurrencyCompact(-2_000_000)).toBe('-R2.0M');
  });
});

describe('formatPercentage', () => {
  it('defaults to one decimal and respects an explicit precision', () => {
    expect(formatPercentage(12.34)).toBe('12.3%');
    expect(formatPercentage(50)).toBe('50.0%');
    expect(formatPercentage(12.345, 2)).toBe('12.35%');
    expect(formatPercentage(7, 0)).toBe('7%');
  });
});

describe('date helpers', () => {
  const d = new Date('2026-06-01T09:05:00Z');

  it('formatDate accepts a Date or an ISO string and returns a non-empty string', () => {
    expect(typeof formatDate(d)).toBe('string');
    expect(formatDate(d).length).toBeGreaterThan(0);
    // string and Date inputs for the same instant agree
    expect(formatDate('2026-06-01T09:05:00Z')).toBe(formatDate(d));
  });

  it('formatDate forwards Intl options', () => {
    const out = formatDate(d, { year: 'numeric', month: 'long', day: 'numeric' });
    expect(out).toMatch(/2026/);
  });

  it('formatTime returns a 2-digit hour:minute string by default', () => {
    expect(formatTime(d)).toMatch(/\d{2}:\d{2}/);
  });

  it('formatDateTime joins date and time with a space', () => {
    const out = formatDateTime(d);
    expect(out).toBe(`${formatDate(d)} ${formatTime(d)}`);
    expect(out).toContain(' ');
  });
});

describe('midSentence', () => {
  it('begins small, and leaves an abbreviation alone', () => {
    expect(midSentence('Date filed')).toBe('date filed');
    expect(midSentence('A FATF high-risk country')).toBe('a FATF high-risk country');
    expect(midSentence('PEP result')).toBe('PEP result');
    expect(midSentence('goAML ref')).toBe('goAML ref');
    expect(midSentence('')).toBe('');
  });
});

describe('formatFileSize', () => {
  it('picks the largest fitting unit', () => {
    expect(formatFileSize(0)).toBe('0 Bytes');
    expect(formatFileSize(512)).toBe('512 Bytes');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(2.34 * 1024 * 1024)).toBe('2.34 MB');
    expect(formatFileSize(3 * 1024 * 1024 * 1024)).toBe('3 GB');
  });
});

describe('formatRand', () => {
  it('writes an amount with its cents only when it has any', () => {
    expect(formatRand(1250000)).toBe('R1,250,000');
    expect(formatRand(1250000.5)).toBe('R1,250,000.50');
    expect(formatRand(-55000)).toBe('-R55,000');
  });

  it('leaves out the tail of a sum of fractions', () => {
    expect(formatRand(1000.1 + 2000.2)).toBe('R3,000.30');
  });
});

describe('formatDay and formatDayTime', () => {
  it('write the day first, and a dash for what is no date', () => {
    expect(formatDay(new Date(2026, 10, 2))).toBe('02 Nov 2026');
    expect(formatDayTime(new Date(2026, 10, 2, 14, 5))).toBe('02 Nov 2026, 14:05');
    // By the clock in South Africa, wherever the machine stands.
    expect(formatDayTime('2026-11-02T22:05:00.000Z', SA_TIME)).toBe('03 Nov 2026, 00:05');
    expect(formatDay('2026-11-02T22:05:00.000Z', SA_TIME)).toBe('03 Nov 2026');
    expect(formatDay('not a date')).toBe('—');
    expect(formatDayTime('')).toBe('—');
  });
});

/**
 * WHY THIS EXISTS: without a locale a date or a number follows the language of the
 * reader's browser. Many computers here run in American English, and there 2 November
 * stood as "11/2/2026" on records of advice, policies and signed forms: 11 February to
 * everybody else.
 * WHEN THIS FAILS: use `formatDay`, `formatDayTime`, `formatTime`, `formatNumber` or
 * `formatRand` from this folder, or name the locale: 'en-ZA' for a day or a time,
 * 'en-US' for a number.
 */
describe('dates and numbers in the app', () => {
  const sources = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src'], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 64,
  })
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__') && existsSync(file))
    .map((file) => ({ file, lines: readFileSync(file, 'utf8').split('\n') }));
  const found = (isWrong: (line: string, next: string) => boolean) =>
    sources.flatMap(({ file, lines }) =>
      lines.flatMap((line, i) => (isWrong(line, lines[i + 1] ?? '') ? `${file}:${i + 1}` : [])),
    );

  it('do not follow the language of the browser', () => {
    const byBrowser = /\.toLocale(?:Date|Time)?String\(\s*(?:\)|\[\]|undefined\b)/;
    const opensOnTheNext = /\.toLocale(?:Date|Time)?String\($/;
    expect(
      found(
        (line, next) =>
          byBrowser.test(line) ||
          (opensOnTheNext.test(line) && /^\s*(?:\)|\[\]|undefined\b)/.test(next)),
      ),
    ).toEqual([]);
  });

  it('name the day before the month', () => {
    // date-fns: 'MMM d', 'EEEE, MMMM d, yyyy' and 'LLL dd, y'.
    const monthFirst = /'[^']*\b(?:LLLL?|MMMM?) (?:d|do|dd)\b[^']*'/;
    // "Wed Dec 30 2026": good to compare two days with, not to show one.
    const isShown = (line: string) =>
      line.includes('.toDateString()') && !/===|new Date\(.*\.toDateString\(\)\)/.test(line);
    expect(found((line) => monthFirst.test(line) || isShown(line))).toEqual([]);
  });
});
