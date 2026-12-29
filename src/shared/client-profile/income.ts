/**
 * A client's income a month is on file under two names. The client's own
 * profile reads and writes the first of each pair; staff's pages, the client
 * report and the needs analyses read the second. What a client typed stood at
 * R0 for staff, and what staff had typed stood at R0 for the client.
 */
const INCOME_NAMES = [
  ['grossIncome', 'grossMonthlyIncome', 'grossAnnualIncome'],
  ['netIncome', 'netMonthlyIncome', 'netAnnualIncome'],
] as const;

type Fields = Record<string, unknown>;

/** Some older records hold the amount as text. */
function amountOf(value: unknown): unknown {
  return typeof value === 'string' && Number.isFinite(Number(value)) ? Number(value) : value;
}

/**
 * A record with each income under both names. Staff's page stores both and the
 * client's only its own, so where the two differ the client's is the later one.
 *
 * R0 under the client's name says nothing by itself: every new profile starts
 * with it. Both pages store the year's income along with the month's, so with
 * R0 for the year as well, the client took the income out.
 */
export function withBothIncomes(record: Fields): Fields {
  const both = { ...record };
  for (const [ownName, staffName, yearName] of INCOME_NAMES) {
    const own = amountOf(record[ownName]);
    const amount = own || amountOf(record[staffName]);
    const takenOut = own === 0 && amountOf(record[yearName]) === 0;
    if (amount) both[ownName] = both[staffName] = takenOut ? 0 : amount;
  }
  return both;
}

/**
 * The income on a client's application, as a profile holds it. The application's
 * own answers are ranges ("R50,001 – R75,000"), which are no amount: R0. An
 * import can hold the amount itself.
 */
export function incomeFromApplication(answer: unknown) {
  const text = String(answer ?? '')
    .replace(/[R\s]/g, '')
    .replace(/,(?=\d{3}(?!\d))/g, '')
    .replace(',', '.');
  const month = /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : 0;
  return { grossIncome: month, grossMonthlyIncome: month, grossAnnualIncome: month * 12 };
}

/** A change to one of the two names, made to both: also when the income is now R0. */
export function incomeUnderBothNames(change: Fields): Fields {
  const both = { ...change };
  for (const [ownName, staffName] of INCOME_NAMES) {
    if (change[staffName] === undefined && ownName in change) both[staffName] = change[ownName];
    if (change[ownName] === undefined && staffName in change) both[ownName] = change[staffName];
  }
  return both;
}
