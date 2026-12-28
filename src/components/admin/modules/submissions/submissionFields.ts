/** What someone typed in a form, as the labelled lines their submission's page shows. */
import { format, isValid, parseISO } from 'date-fns';
import { inWords } from '../../../../shared/quotes/quoteDetails';
import { sentence, text, words } from './submissionSummary';
import type { Submission } from './types';

type Fields = Record<string, unknown>;
export interface Field {
  key: string;
  label: string;
  value: string;
}

/** IDs that mean nothing to a reader, and what the page shows elsewhere. */
const ELSEWHERE = new Set([
  'quoteRequestId',
  'contactFormId',
  'consultationId',
  'parentSubmissionId',
  'clientId',
  'userId',
  'applicationId',
  'holdingId',
  'calculatorId',
  'phone',
  'cellphone',
  'mobile',
  // The answers of a quote have headings of their own.
  'productDetails',
  // A sign-up's status is as it was on the day they signed up.
  'applicationStatus',
  'signupTimestamp',
]);
/** The page shows these of a sign-up in a card of its own. */
const APPLICATION = new Set(['applicationNumber', 'accountType']);
/** A form that sends both the code and its words needs only the words. */
const WORDS_FOR: Record<string, string> = {
  changeType: 'changeTypeLabel',
  service: 'serviceLabel',
};
const LABELS: Record<string, string> = {
  changeTypeLabel: 'Change',
  serviceLabel: 'Service',
  productName: 'Product',
  meetingType: 'Meeting',
  stage: 'Form',
  answer: 'Result',
  changeSummary: 'About the change',
  additionalNotes: 'Notes',
};
/** Picked from a list, so sent as "retirement-planning". */
const PICKED = new Set(['service', 'changeType', 'meetingType', 'clientType']);
const STAGES: Record<string, string> = { initial: 'First step only', full: 'Full quote' };
/** What they wrote themselves reads best last. */
const LAST = ['changeSummary', 'additionalNotes', 'message'];

const plain = (key: string) =>
  sentence(
    key
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/_/g, ' ')
      .trim()
      .toLowerCase(),
  );

function dated(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/.test(value)) return value;
  const date = parseISO(value);
  if (!isValid(date)) return value;
  return format(date, value.includes('T') ? "d MMM yyyy 'at' HH:mm" : 'd MMM yyyy');
}

/** Empty when they left it out. */
function valueOf(key: string, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return inWords(value, key);
  const said = String(value).trim();
  if (key === 'stage') return STAGES[said] ?? sentence(said);
  if (PICKED.has(key)) return sentence(words(said));
  return dated(said);
}

export const phoneOf = ({ phone, cellphone, mobile }: Fields) =>
  text(phone) || text(cellphone) || text(mobile);

/** Every line the form filled in. The answers of a quote are `quoteSections`. */
export function submissionFields(
  { type, sourceChannel, payload }: Submission,
  { inDownload = false } = {},
): Field[] {
  const askVasco = sourceChannel === 'ask_vasco';
  const product = text(payload.productName).toLowerCase();
  const hidden = (key: string) =>
    ELSEWHERE.has(key) ||
    (type === 'client_signup' && !inDownload && APPLICATION.has(key)) ||
    // It only says where they asked.
    (key === 'clientType' && askVasco) ||
    // A quote sends the service in words as well, as the product.
    (key === 'service' && words(payload.service).toLowerCase() === product) ||
    !!text(payload[WORDS_FOR[key]]);

  const read = (fields: Fields, path: string): Field[] =>
    Object.entries(fields).flatMap(([name, value]) => {
      if (!path && hidden(name)) return [];
      const key = path + name;
      const label =
        askVasco && key === 'service' ? 'Topic' : (!path && LABELS[name]) || plain(name);
      const nested = value && typeof value === 'object' && !Array.isArray(value);
      if (nested && key.split('.').length <= 3) return read(value as Fields, key + '.');
      const said = valueOf(name, value);
      return said ? [{ key, label, value: said }] : [];
    });

  const lines = read(payload, '');
  const last = (key: string) => LAST.indexOf(key);
  return lines.sort((a, b) => last(a.key) - last(b.key));
}
