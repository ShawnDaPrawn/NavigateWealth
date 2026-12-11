/**
 * A living annuity run year by year. Pure.
 *
 * The retiree asks for an income that rises with inflation. Each year the
 * income is that amount, held inside the band the law allows: no less than
 * 2.5% and no more than 17.5% of the capital at the start of the year. Once
 * the ceiling binds, the income is whatever 17.5% of a shrinking capital
 * gives. Income is drawn through the year, so on average it misses half a
 * year's growth.
 */
import { TAX_YEAR } from '../../tax/taxYear';

const BAND = TAX_YEAR.livingAnnuity;

export interface DrawdownYear {
  age: number;
  /** Capital at the start of the year. */
  capital: number;
  /** Income for the year. */
  income: number;
  /** Income as a share of the capital at the start of the year, a decimal. */
  rate: number;
  /** The income in today's money. */
  realIncome: number;
  /** True when the 17.5% ceiling held the income below what was asked for. */
  capped: boolean;
}

export interface Drawdown {
  years: DrawdownYear[];
  /** The first age at which the ceiling holds the income back, if it does. */
  cappedFromAge: number | null;
  /** The first age at which the income in today's money is under half the first year's. */
  halvedAtAge: number | null;
}

export function runDrawdown(input: {
  capital: number;
  /** First-year income as a share of the capital, a decimal. */
  drawdownRate: number;
  /** Return after fees, a decimal. */
  netReturn: number;
  inflation: number;
  age: number;
  toAge?: number;
}): Drawdown {
  const toAge = input.toAge ?? 100;
  const years: DrawdownYear[] = [];
  let capital = input.capital;
  let wanted = input.capital * input.drawdownRate;
  let cappedFromAge: number | null = null;
  let halvedAtAge: number | null = null;
  const firstIncome = wanted;

  for (let age = input.age; age <= toAge; age++) {
    const ceiling = capital * BAND.maxDrawdown;
    const floor = capital * BAND.minDrawdown;
    const capped = wanted > ceiling + 1e-9;
    const income = Math.max(floor, Math.min(wanted, ceiling));
    const deflator = Math.pow(1 + input.inflation, age - input.age);
    const realIncome = income / deflator;
    years.push({
      age,
      capital,
      income,
      rate: capital > 0 ? income / capital : 0,
      realIncome,
      capped,
    });
    if (capped && cappedFromAge === null) cappedFromAge = age;
    if (halvedAtAge === null && realIncome < firstIncome / 2) halvedAtAge = age;

    capital = Math.max(
      0,
      capital * (1 + input.netReturn) - income * Math.pow(1 + input.netReturn, 0.5),
    );
    wanted *= 1 + input.inflation;
  }
  return { years, cappedFromAge, halvedAtAge };
}
