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

/** Letters among the digits, as in a passport number or an IBAN. "31Dec2026" is a date, "VAT201" a form. */
const MIXED = String.raw`(?=(?:[a-z]*\d){3})(?![a-z\d]*(?<!\d)(?:19|20)\d\d(?!\d))[a-z\d]{8,}`;

/** A long number, or a date, so that a number beginning inside a date is not taken for one. */
const LONG_NUMBER = new RegExp(
  String.raw`(?<!\d)${DATE}|(?<![a-z\d])(?:[a-z]{0,2}\d(?:[ -]?\d){5,}(?:[a-z]+\d[a-z\d]*)?|${MIXED})`,
  'gi',
);
const IS_DATE = new RegExp(`^${DATE}$`);

/** What names an identity, tax or bank account number. */
const LABEL = String.raw`\b(?:id|identity|passport|tax|vat|sars|bank|account|acc|acct|a\/c)\b`;
const NUMBER_WORD = String.raw`(?:number|num|no|nr|ref|reference)s?\b`;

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

/** Puts something else in the place of each such number. */
export const replaceNumbers = (text: string, instead: (number: string) => string) =>
  text
    .replace(ID_NUMBER, instead)
    .replace(BOXED_NUMBER, instead)
    .replace(LONG_NUMBER, (number: string, at: number, all: string) => {
      const before = words(all.slice(Math.max(0, at - 100), at));
      return IS_DATE.test(number) || !NAMED.test(before) || isAmount(number, before)
        ? number
        : instead(number);
    });

export const withoutNumbers = (text: string) => replaceNumbers(text, () => REMOVED);

/** A field that holds nothing but such a number: "Passport Number", "ID", "Tax Reference Number". */
const NUMBER_FIELD = new RegExp(
  String.raw`${LABEL}[^a-z]*${NUMBER_WORD}|\b(?:id|identity|passport)\b[^a-z]*(?:\(.*)?$`,
  'i',
);
/** Its value, in any shape. A date or a short row number is not one. */
const isNumber = (value: string) =>
  /\d/.test(value) && value.replace(/[^a-z\d]/gi, '').length > 5 && !IS_DATE.test(value.trim());
/** Such a field with such a value. */
export const isNumberField = (name: string, value: string) =>
  NUMBER_FIELD.test(words(name)) && isNumber(value);

/** A record, value by value: a field's name is the label of what is in it. */
export function recordWithoutNumbers<T>(value: T, field?: string, parent?: string): T;
export function recordWithoutNumbers(value: unknown, field = '', parent = ''): unknown {
  if (Array.isArray(value)) return value.map((item) => recordWithoutNumbers(item, field, parent));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, recordWithoutNumbers(child, key, field)]),
    );
  if (typeof value !== 'string' && typeof value !== 'number') return value;
  // A number in the field's own name is not part of the value.
  const name = words(field).replace(/\d/g, '').trim();
  if (isNumberField(`${parent} ${name}`, String(value))) return REMOVED;
  const label = name + ': ';
  const clean = withoutNumbers(label + value).slice(label.length);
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

const EMAIL = /[^\s@<>()[\],;:"]{1,64}@[^\s@<>()[\],;:"]{0,254}[^\s@<>()[\],;:".]/g;
/** A South African number, or any that starts with + or 00. "01-12-2026" is a date. */
const PHONE =
  /(?<!\d)(?!\d\d([.-])\d\d\1(?:19|20)\d\d)(?:(?:\+|00)\d{1,3}(?:[ ().-]{0,2}\d){7,11}|(?:27|0)(?:[ ().-]{0,2}\d){9})(?!\d)/g;

/** How to reach someone, typed among other words. */
export const withoutContacts = (text: string) =>
  text.replace(EMAIL, '[email removed]').replace(PHONE, '[phone number removed]');

const SECRET =
  /\b(?:password|passcode|passphrase|otp|pin|secret|api[ _-]?key|token)["']?\s*(?:[:=]\s*\S|is\s+\S*\d|\d{4,8}\b)|\b(?:nwvc_|sk-|sb_secret_|eyJ)[\w.-]{12,}/i;

export const carriesSecret = (text: string) => SECRET.test(text) || SECRET.test(words(text));

/**
 * What a person typed or pasted on a To-Do card. The whole text goes when it
 * looks like it holds a password, because the password may be on another line.
 */
export const cardText = (text: string) =>
  carriesSecret(text) ? '[left out: it may hold a password or code]' : withoutNumbers(text);
