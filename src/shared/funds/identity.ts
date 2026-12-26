/**
 * What tells one fund from another: its ISIN and share class, and the
 * currency it is priced in.
 *
 * An ISIN names a share class, not a fund. The same fund can be class A on one
 * platform and class C on another, with two ISINs and two fees. The library
 * keeps one row per fund, for the class most clients hold.
 *
 * Imports nothing, so the browser and the Edge Functions share it.
 * See docs/architecture/fund-library.md.
 */

/** The currencies a fund may be priced in, rand first. */
export const FUND_CURRENCIES = ['ZAR', 'USD', 'GBP', 'EUR', 'CHF', 'JPY', 'AUD'] as const;
export type FundCurrency = (typeof FUND_CURRENCIES)[number];

export const FUND_CURRENCY_LABEL: Record<FundCurrency, string> = {
  ZAR: 'Rand',
  USD: 'US dollar',
  GBP: 'British pound',
  EUR: 'Euro',
  CHF: 'Swiss franc',
  JPY: 'Japanese yen',
  AUD: 'Australian dollar',
};

export const isFundCurrency = (value: unknown): value is FundCurrency =>
  (FUND_CURRENCIES as readonly unknown[]).includes(value);

/**
 * Whether a fund is offshore: priced in a foreign currency. A rand fund that
 * invests overseas is onshore (the owner's rule, December 2026). How much a
 * fund holds overseas is another figure, `Fund.offshore`.
 */
export const isOffshoreFund = (fund: { currency: FundCurrency }): boolean =>
  fund.currency !== 'ZAR';

export const SHARE_CLASS_MAX = 20;

/** An ISIN as it is stored: capitals, without the spaces some lists print. */
export const normaliseIsin = (value: string): string => value.replace(/[\s-]+/g, '').toUpperCase();

/**
 * Whether this is an ISIN: two letters, nine letters or digits and a check
 * digit that is right (ISO 6166), so one mistyped character is caught.
 */
export function isIsin(value: string): boolean {
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(value)) return false;
  // Letters count as two digits (A = 10 … Z = 35), then the Luhn check.
  const digits = [...value].map((char) => parseInt(char, 36)).join('');
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const digit = Number(digits[digits.length - 1 - i]);
    const doubled = i % 2 === 1 ? digit * 2 : digit;
    sum += doubled > 9 ? doubled - 9 : doubled;
  }
  return sum % 10 === 0;
}
