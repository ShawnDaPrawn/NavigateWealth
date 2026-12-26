/** What someone typed in a form, as the labelled lines their submission's page shows. */
import { format, isValid, parseISO } from 'date-fns';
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
]);
/** A sign-up's own card shows these. Its status is as it was on the day they signed up. */
const APPLICATION = new Set([
  'applicationNumber',
  'accountType',
  'applicationStatus',
  'signupTimestamp',
]);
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

const rand = (amount: unknown) =>
  'R' +
  Math.round(Number(amount))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function child(one: Fields, i: number): string {
  return `Child ${i + 1}: ${one.dob ? dated(String(one.dob)) : `Age ${one.age}`}`;
}

/** Empty when they left it out. */
function valueOf(key: string, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    if (value.every((one) => typeof one !== 'object')) return value.join(', ');
    // The form is public, so a list may hold anything.
    if (value.every((one) => one && typeof one === 'object' && ('dob' in one || 'age' in one)))
      return value.map(child).join(', ');
    return JSON.stringify(value, null, 2);
  }
  if (typeof value === 'object')
    return Object.keys(value).length ? JSON.stringify(value, null, 2) : '';
  const said = String(value).trim();
  if (key === 'stage') return STAGES[said] ?? sentence(said);
  if (PICKED.has(key)) return sentence(words(said));
  return dated(said);
}

/** A cover chosen in the first quote form: the amount, or that they want help choosing it. */
function cover(chosen: Fields): string {
  if (chosen.adviser_assist) return 'Adviser assistance requested';
  if (chosen.amount) return rand(chosen.amount);
  if (chosen.amount_per_month) return rand(chosen.amount_per_month) + ' /month';
  return 'Amount not specified';
}

/** Every line the form filled in. The second step of a quote has a layout of its own. */
export function submissionFields({ type, sourceChannel, payload }: Submission): Field[] {
  const askVasco = sourceChannel === 'ask_vasco';
  const secondStep = (payload.productDetails as Fields | undefined)?.phase === 2;
  const hidden = (key: string) =>
    ELSEWHERE.has(key) ||
    (type === 'client_signup' && APPLICATION.has(key)) ||
    (key === 'productDetails' && secondStep) ||
    // It only says where they asked.
    (key === 'clientType' && askVasco) ||
    !!text(payload[WORDS_FOR[key]]);

  const read = (fields: Fields, path: string): Field[] =>
    Object.entries(fields).flatMap(([name, value]) => {
      if (!path && hidden(name)) return [];
      const key = path + name;
      const label =
        askVasco && key === 'service' ? 'Topic' : (!path && LABELS[name]) || plain(name);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const inner = value as Fields;
        if ('selected' in inner && 'adviser_assist' in inner)
          return inner.selected ? [{ key, label, value: cover(inner) }] : [];
        if (key.split('.').length <= 3) return read(inner, key + '.');
      }
      const said = valueOf(name, value);
      return said ? [{ key, label, value: said }] : [];
    });

  const lines = read(payload, '');
  const last = (key: string) => LAST.indexOf(key);
  return lines.sort((a, b) => last(a.key) - last(b.key));
}
