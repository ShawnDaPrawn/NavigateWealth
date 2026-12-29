/**
 * What a task made from a submission says. Everything about the request is on
 * the card, because that is all an agent sees. How to reach the person is not:
 * the card links to the submission, which only staff can open.
 */
import { SITE_ORIGIN } from '../../../utils/siteOrigin.ts';
import { officeDateTime } from './office-time.ts';
import {
  signedInClientId,
  type Submission,
  type SubmissionType,
} from './repositories/submissions-repository.ts';

/** The task's description field holds 5,000 characters. */
const DESCRIPTION_MAX = 5000;
const TITLE_MAX = 200;
const LINE_MAX = 3500;

const NOUN: Record<SubmissionType, string> = {
  quote: 'Quote request',
  will_draft: 'Will draft',
  tax_planning: 'Tax planning request',
  consultation: 'Consultation booking',
  contact: 'Contact form',
  client_signup: 'New client sign-up',
  change_request: 'Change request',
  calculator: 'Calculator report',
};

/** The parts of each form that say what is wanted. A field not named here stays on the submission. */
const LINES: [field: string, label: string][] = [
  ['changeTypeLabel', 'Change'],
  ['serviceLabel', 'Service'],
  ['service', 'Service'],
  ['productName', 'Product'],
  ['provider', 'Provider'],
  ['policyNumber', 'Policy number'],
  ['coverage', 'Cover'],
  ['preferredProvider', 'Preferred provider'],
  ['meetingType', 'Meeting'],
  ['preferredDate', 'Preferred date'],
  ['preferredTime', 'Preferred time'],
  ['calculator', 'Calculator'],
  ['answer', 'Result'],
  ['changeSummary', 'About the change'],
  ['additionalNotes', 'Their note'],
  ['message', 'Message'],
];

export const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** A form sends a service as "retirement-planning". */
const words = (value: string) =>
  /^[a-z]+([-_][a-z]+)*$/.test(value)
    ? value.charAt(0).toUpperCase() + value.slice(1).replace(/[-_]/g, ' ')
    : value;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const submissionUrl = (id: string) =>
  `${SITE_ORIGIN}/admin?${new URLSearchParams({ module: 'submissions', id })}`;

type Request = Pick<Submission, 'type' | 'sourceChannel' | 'payload' | 'submitterName'>;

/** Who wants what, in one line, and what they sent. How to reach them is in neither. */
export function requestText(request: Request): { title: string; sent: string } {
  const { type, sourceChannel, payload } = request;
  const field = (name: string) => {
    const value = payload[name];
    if (typeof value === 'number') return String(value);
    return typeof value === 'string' ? value.trim() : '';
  };
  const noun = sourceChannel === 'ask_vasco' ? 'Ask Vasco hand-off' : NOUN[type];
  const who = flat(request.submitterName ?? '') || 'someone who left no name';
  const about =
    field('changeTypeLabel') || field('productName') || field('service') || field('calculator');
  const title = `${noun} from ${who}${about ? ': ' + words(flat(about)) : ''}`;
  // The portal and the quote forms send a service twice: its name, and the word its address uses.
  const twice = field('serviceLabel') || same(words(field('service')), field('productName'));
  const lines = LINES.filter(([name]) => field(name) && !(name === 'service' && twice)).map(
    ([name, label]) => `${label}: ${cut(words(field(name)), LINE_MAX)}`,
  );
  return {
    title: cut(title, TITLE_MAX),
    sent: lines.join('\n') || 'Nothing besides their details.',
  };
}

export function taskText(submission: Submission): { title: string; description: string } {
  const { sourceChannel, submittedAt } = submission;
  const { title, sent } = requestText(submission);
  const signedIn = !!signedInClientId(submission);
  const place = {
    client_portal: 'in the client portal',
    ask_vasco: signedIn ? 'to Ask Vasco in the client portal' : 'to Ask Vasco on the website',
    website_form: 'on the website',
    // The public form may say this about itself, so it proves nothing about who sent it.
    admin: 'on the website',
  }[sourceChannel];
  const head = [
    `Sent ${place} on ${officeDateTime(new Date(submittedAt))}.`,
    ...(signedIn
      ? []
      : [
          'They were not signed in, so check who you are speaking to before you share anything about a client.',
        ]),
    '',
    'WHAT THEY SENT',
  ].join('\n');
  const tail = `\n\nHow to reach them, and everything they sent: ${submissionUrl(submission.id)}`;
  const body = cut(sent, DESCRIPTION_MAX - head.length - tail.length - 1);
  return { title, description: `${head}\n${body}${tail}` };
}
