/**
 * Time-value-of-money helpers shared by the calculators. Pure.
 *
 * Rates are decimals per year (0.1 for 10%). Monthly rates are the effective
 * equivalent of the annual rate, (1 + r)^(1/12) − 1, so twelve months of growth
 * compound to exactly the annual rate. Loan interest is the exception: lenders
 * quote a nominal rate compounded monthly, so loans use rate ÷ 12.
 */

/** Age range accepted by the annuity projections. */
export function isAnnuityAge(age: number): boolean {
  return isNumber(age) && age >= 40 && age <= 99;
}

/** A typed percentage (7.5) as a decimal rate (0.075). */
export function rate(percent: number): number {
  return percent / 100;
}

/** The effective monthly rate equivalent to an effective annual rate. */
export function monthlyEffectiveRate(annualRate: number): number {
  return Math.pow(1 + annualRate, 1 / 12) - 1;
}

/** Return after inflation: (1 + nominal) ÷ (1 + inflation) − 1. */
export function realRate(nominalRate: number, inflationRate: number): number {
  return (1 + nominalRate) / (1 + inflationRate) - 1;
}

/** What an amount grows to after `years` at `annualRate`. */
export function futureValue(amount: number, annualRate: number, years: number): number {
  return amount * Math.pow(1 + annualRate, years);
}

/** What a future amount is worth today, discounted at `annualRate`. */
export function presentValue(amount: number, annualRate: number, years: number): number {
  return amount / Math.pow(1 + annualRate, years);
}

/**
 * Future value of a payment made at the end of every month for `months`,
 * growing at `monthlyRate`, where the payment itself steps up by `escalation`
 * (a decimal, once every twelve payments).
 */
export function futureValueOfMonthlyPayments(
  payment: number,
  monthlyRate: number,
  months: number,
  escalation = 0,
): number {
  let balance = 0;
  let current = payment;
  for (let month = 1; month <= months; month++) {
    balance = balance * (1 + monthlyRate) + current;
    if (month % 12 === 0) current *= 1 + escalation;
  }
  return balance;
}

/** The level monthly instalment that repays `principal` over `months`. */
export function loanInstalment(principal: number, annualRate: number, months: number): number {
  if (months <= 0) return 0;
  const monthly = annualRate / 12;
  if (Math.abs(monthly) < 1e-9) return principal / months;
  return (principal * monthly) / (1 - Math.pow(1 + monthly, -months));
}

/** The loan a level monthly `payment` repays over `months`: the instalment sum turned round. */
export function loanFromInstalment(payment: number, annualRate: number, months: number): number {
  if (months <= 0) return 0;
  const monthly = annualRate / 12;
  if (Math.abs(monthly) < 1e-9) return payment * months;
  return (payment * (1 - Math.pow(1 + monthly, -months))) / monthly;
}

/** What is still owed on a loan after `months` payments of `payment`, never below zero. */
export function loanBalanceAfter(
  principal: number,
  annualRate: number,
  payment: number,
  months: number,
): number {
  const monthly = annualRate / 12;
  let balance = principal;
  for (let month = 0; month < months && balance > 0; month++) {
    balance = Math.max(0, balance * (1 + monthly) - payment);
  }
  return balance;
}

export interface LoanRunOff {
  /** Months until the balance reaches zero. */
  months: number;
  totalInterest: number;
  /** False when the payment never covers the interest, so the loan never ends. */
  repays: boolean;
}

/** Runs a loan down month by month at a fixed payment. Capped at 100 years. */
export function runOffLoan(principal: number, annualRate: number, payment: number): LoanRunOff {
  const monthly = annualRate / 12;
  let balance = principal;
  let totalInterest = 0;
  let months = 0;
  while (balance > 0.005 && months < 1200) {
    const interest = balance * monthly;
    if (payment <= interest) return { months, totalInterest, repays: false };
    totalInterest += interest;
    balance = balance + interest - payment;
    months++;
  }
  return { months, totalInterest, repays: balance <= 0.005 };
}

/**
 * The reason a return less fees cannot be used, or null when it can. A net
 * return of −100% or worse has no monthly equivalent, and every figure built
 * on it would be meaningless.
 */
export function netReturnProblem(returnPercent: number, feesPercent = 0): string | null {
  if (!isNumber(returnPercent) || !isNumber(feesPercent)) return 'Enter the return and the fees.';
  if (feesPercent < 0) return 'Fees cannot be negative.';
  if (returnPercent > 100) return 'Enter a return of 100% a year or less.';
  return returnPercent - feesPercent <= -100
    ? 'Enter a return and fees that leave something invested.'
    : null;
}

/**
 * The reason a typed percentage cannot be used, or null when it can. `what`
 * finishes the sentence "Enter …": "an inflation rate", "a yearly increase".
 * Every percentage a calculator compounds or divides by needs a range: −100%
 * divides by zero, and anything below it flips the sign of the amount each
 * year.
 */
export function percentProblem(
  percent: number,
  what: string,
  min: number,
  max: number,
): string | null {
  return isNumber(percent) && percent >= min && percent <= max
    ? null
    : `Enter ${what} between ${percentText(min)} and ${percentText(max)}.`;
}

/** Inflation between −20% and 50% a year. */
export function inflationProblem(percent: number): string | null {
  return percentProblem(percent, 'an inflation rate', -20, 50);
}

/** A yearly increase (a contribution, a salary, a cost) between −20% and 50%. */
export function escalationProblem(percent: number, what = 'a yearly increase'): string | null {
  return percentProblem(percent, what, -20, 50);
}

/** "R1,234,567": whole rands, for sentences. Screens format figures themselves. */
export function rands(amount: number): string {
  // Rounded first: an amount under half a rand below zero is R0, not "-R0".
  return `${Math.round(amount) < 0 ? '-' : ''}R${numberText(Math.abs(amount))}`;
}

/** "12,000": a whole number with thousands separators, for sentences. */
export function numberText(value: number): string {
  const whole = Math.round(Math.abs(value))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${value < 0 ? '-' : ''}${whole}`;
}

/** "7.5%" from a typed percentage; trailing zeros dropped. */
export function percentText(percent: number): string {
  return `${Number(percent.toFixed(2))}%`;
}

/** "12 years", "1 year 3 months", "8 months". */
export function durationText(months: number): string {
  const whole = Math.max(0, Math.round(months));
  const years = Math.floor(whole / 12);
  const rest = whole % 12;
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? 'year' : 'years'}`);
  if (rest > 0 || years === 0) parts.push(`${rest} ${rest === 1 ? 'month' : 'months'}`);
  return parts.join(' ');
}

/** True for a usable, finite number. */
export function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
