/**
 * Free text on its way to or from an outside agent.
 *
 * A task's words are typed by people and pasted from emails, so identity, tax
 * and bank account numbers are taken out before a model reads them
 * (GUIDELINES §24.2). What an agent writes back may never carry a password.
 */
const REMOVED = '[number removed]';

/** 13 digits, plain or in the ID book's 6-4-2-1 or 6-4-3 groups. */
const ID_NUMBER = /(?<!\d)\d{6}[ -]?\d{4}[ -]?\d{2}[ -]?\d(?!\d)/g;

/** Nine or more single digits in a row: a number written in a form's boxes. */
const BOXED_NUMBER = /(?<!\d)\d(?:[ \t|]+\d){8,}(?!\d)/g;

/** A date, a year or a pair of years, which a label may come before and which stays. */
const DATE = String.raw`(?:(?:19|20)\d\d(?:-\d\d-\d\d|[ -](?:19|20)\d\d)?|\d\d-\d\d-(?:19|20)\d\d)(?!\d)`;

/** A long number, or a date, so that a number beginning inside a date is not taken for one. */
const LONG_NUMBER = new RegExp(
  String.raw`(?<!\d)${DATE}|(?<![a-z\d])[a-z]{0,2}\d(?:[ -]?\d){5,}`,
  'gi',
);
const IS_DATE = new RegExp(`^${DATE}$`);

/** What names an identity, tax or bank account number. */
const LABEL = String.raw`\b(?:id|identity|passport|tax|vat|sars|bank|account|acc|acct|a\/c)\b`;
const NUMBER_WORD = String.raw`(?:number|num|no|nr|ref|reference)\b`;

/** The label just before the number, or alone on the line above it. */
const NAMED = new RegExp(
  String.raw`${LABEL}(?:(?:(?<!\d)${DATE}|[^\n\d]){0,40}|(?:[ \t]*${NUMBER_WORD})*[ \t.:]*\r?\n[ \t]*)$`,
  'i',
);

/** "account_number" and "accountNumber" as words. */
const words = (text: string) => text.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');

/** R1 250 000: the amount in an account, not its number. */
const isAmount = (number: string, before: string) =>
  /^r?\d{1,3}(?: \d{3})+$/i.test(number) && (/^r/i.test(number) || /\br $/i.test(before));

export const withoutNumbers = (text: string) =>
  text
    .replace(ID_NUMBER, REMOVED)
    .replace(BOXED_NUMBER, REMOVED)
    .replace(LONG_NUMBER, (number: string, at: number, all: string) => {
      const before = words(all.slice(Math.max(0, at - 100), at));
      return IS_DATE.test(number) || !NAMED.test(before) || isAmount(number, before)
        ? number
        : REMOVED;
    });

/** A record, value by value: a field's name is the label of what is in it. */
export function recordWithoutNumbers<T>(value: T, field?: string): T;
export function recordWithoutNumbers(value: unknown, field = ''): unknown {
  if (Array.isArray(value)) return value.map((item) => recordWithoutNumbers(item, field));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, recordWithoutNumbers(child, key)]),
    );
  if (typeof value !== 'string' && typeof value !== 'number') return value;
  // A number in the field's own name is not part of the value.
  const name = words(field).replace(/\d/g, '') + ': ';
  const clean = withoutNumbers(name + value).slice(name.length);
  return clean === String(value) ? value : clean;
}

/** A column heading: "Account number", "ID/Passport no", "bank_account_no", "Savings account". */
const HEADING = new RegExp(String.raw`${LABEL}[\s.:#-]*(?:${NUMBER_WORD}|(?:\(.*)?$)`, 'i');
const CELLS = /"[^"]*"|[^,;\t\n"]+|[,;\t\n]/g;

/** The same for a CSV file, where a number's label is at the top of its column. */
export function tableWithoutNumbers(text: string) {
  const named = new Set<number>();
  let column = 0;
  const table = text.replace(CELLS, (cell) => {
    if (/^[,;\t\n]$/.test(cell)) {
      column = cell === '\n' ? 0 : column + 1;
      return cell;
    }
    if (!/\d/.test(cell)) {
      if (HEADING.test(words(cell.replace(/"/g, '')).trim())) named.add(column);
      return cell;
    }
    if (!named.has(column)) return cell;
    return cell.replace(LONG_NUMBER, (number) => (IS_DATE.test(number) ? number : REMOVED));
  });
  return withoutNumbers(table);
}

const SECRET =
  /\b(?:password|passcode|passphrase|otp|pin|secret|api[ _-]?key|token)["']?\s*(?:[:=]\s*\S|is\s+\S*\d|\d{4,8}\b)|\b(?:nwvc_|sk-|sb_secret_|eyJ)[\w.-]{12,}/i;

export const carriesSecret = (text: string) => SECRET.test(text) || SECRET.test(words(text));
