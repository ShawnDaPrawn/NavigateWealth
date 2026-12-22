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

/** A date, a year or a pair of years, which a label may come before and which stays. */
const DATE = String.raw`(?:(?:19|20)\d\d(?:-\d\d-\d\d|[ -](?:19|20)\d\d)?|\d\d-\d\d-(?:19|20)\d\d)(?!\d)`;

/** A long number named as an identity, tax or bank account number just before it. */
const NAMED_NUMBER = new RegExp(
  String.raw`\b((?:id|identity|passport|tax|vat|sars|bank|account|acc|acct|a\/c)\b(?:(?<!\d)${DATE}|[^\n\d]){0,40}?)(?!${DATE})\b[a-z]{0,2}\d(?:[ -]?\d){5,}`,
  'gi',
);

/** The same number on the line below its label, as forms and statements print it. */
const NUMBER_BELOW = new RegExp(
  String.raw`\b((?:id|identity|passport|tax|vat|sars|bank|account|acc|acct|a\/c)\b(?:[ \t]*(?:number|no|nr|ref|reference))*[ \t.:]*\n[ \t]*)(?!${DATE})[a-z]{0,2}\d(?:[ -]?\d){5,}`,
  'gi',
);

/** Nine or more single digits in a row: a number written in a form's boxes. */
const BOXED_NUMBER = /(?<!\d)\d(?:[ \t|]+\d){8,}(?!\d)/g;

export const withoutNumbers = (text: string) =>
  text
    .replace(ID_NUMBER, REMOVED)
    .replace(BOXED_NUMBER, REMOVED)
    .replace(NUMBER_BELOW, (_match, label: string) => label + REMOVED)
    .replace(NAMED_NUMBER, (_match, label: string) => label + REMOVED);

const SECRET =
  /\b(?:password|passcode|passphrase|otp|pin|secret|api[ _-]?key|token)\s*(?:[:=]\s*\S|is\s+\S*\d|\d{4,8}\b)|\b(?:nwvc_|sk-|sb_secret_|eyJ)[\w.-]{12,}/i;

export const carriesSecret = (text: string) => SECRET.test(text);
