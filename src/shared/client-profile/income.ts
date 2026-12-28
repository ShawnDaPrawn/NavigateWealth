/**
 * A client's income a month is on file under two names. The client's own
 * profile reads and writes the first of each pair; staff's pages, the client
 * report and the needs analyses read the second. What a client typed stood at
 * R0 for staff, and what staff had typed stood at R0 for the client.
 */
const INCOME_NAMES = [
  ['grossIncome', 'grossMonthlyIncome'],
  ['netIncome', 'netMonthlyIncome'],
] as const;

type Fields = Record<string, unknown>;

/** Some older records hold the amount as text. */
function amountOf(value: unknown): unknown {
  return typeof value === 'string' && Number.isFinite(Number(value)) ? Number(value) : value;
}

/**
 * A record with each income under both names. Staff's page stores both and the
 * client's only its own, so where the two differ the client's is the later one.
 */
export function withBothIncomes(record: Fields): Fields {
  const both = { ...record };
  for (const [ownName, staffName] of INCOME_NAMES) {
    const amount = amountOf(record[ownName]) || amountOf(record[staffName]);
    if (amount) both[ownName] = both[staffName] = amount;
  }
  return both;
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
