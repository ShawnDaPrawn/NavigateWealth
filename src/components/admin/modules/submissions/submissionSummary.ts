/** What a submission asks for, in the two short lines a row of the inbox shows, and its page's title. */
import { format, isValid, parseISO } from 'date-fns';
import { SUBMISSION_TYPE_CONFIG } from './constants';
import type { Submission } from './types';

type Fields = Record<string, unknown>;

export const text = (value: unknown) =>
  (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
    .replace(/\s+/g, ' ')
    .trim();
/** A form sends a service as "retirement-planning". */
export const words = (value: unknown) => {
  const slug = text(value);
  return /^[a-z]+([-_][a-z]+)*$/.test(slug) ? slug.replace(/[-_]/g, ' ') : slug;
};
export const sentence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** What the second step of a quote form asked for. */
function quoteDetails(details: Fields): string[] {
  const picked = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  const covers = Object.values((details.risk_needs ?? {}) as Record<string, Fields>).filter(
    (need) => need?.selected,
  ).length;
  const types = picked(details.selected_types);
  return [
    covers ? count(covers, 'cover') : '',
    types ? count(types, details.vertical === 'TaxPlanning' ? 'tax type' : 'type') : '',
    words((details.members as Fields | undefined)?.membership_type),
    words(details.selected_product),
    words(details.benefit_type),
    words(details.selected_document),
  ].filter(Boolean);
}

function askedFor({ preferredDate, preferredTime, meetingType }: Fields): string {
  const day = parseISO(text(preferredDate));
  const when = [
    isValid(day) ? format(day, 'd MMM') : text(preferredDate),
    text(preferredTime),
    words(meetingType).toLowerCase(),
  ].filter(Boolean);
  return when.length ? 'Asked for ' + when.join(', ') : '';
}

export function submissionSummary({ type, sourceChannel, payload }: Submission) {
  const handOff = sourceChannel === 'ask_vasco';
  // A client signed in to Ask Vasco has no topic: its service only says where they asked.
  const topic = handOff && payload.clientId ? '' : words(payload.service);
  const about =
    text(payload.changeTypeLabel) ||
    text(payload.productName) ||
    sentence(topic) ||
    text(payload.calculator);
  const kind = handOff
    ? 'Ask Vasco hand-off'
    : (SUBMISSION_TYPE_CONFIG[type]?.label ?? 'Submission');

  const said =
    text(payload.message) || text(payload.changeSummary) || text(payload.additionalNotes);
  const facts = [
    text(payload.accountType),
    text(payload.applicationNumber),
    text(payload.provider),
    text(payload.policyNumber),
    text(payload.answer),
    { initial: 'First step only', full: 'Full quote' }[text(payload.stage)] ?? '',
    ...quoteDetails((payload.productDetails ?? {}) as Fields),
  ].filter(Boolean);
  return {
    kind,
    about,
    title: [kind, about].filter(Boolean).join(' · '),
    detail: askedFor(payload) || (said && `“${said}”`) || facts.join(' · '),
  };
}
