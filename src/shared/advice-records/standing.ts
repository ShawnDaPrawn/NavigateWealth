/**
 * The wording every Record of Advice carries, whatever it is about: who the
 * firm is, what it earns, the client's rights and where a complaint goes.
 *
 * What it says of the firm is what the firm's published disclosure says
 * (`/legal/fais-disclosure`), and no more (GUIDELINES §23.2). The ombuds'
 * details were checked on 1 January 2027.
 */
import type { AdviceGroup } from './contract.ts';
import type { Decision } from './record.ts';

const SITE = 'www.navigatewealth.co';

export const FIRM = {
  name: 'Navigate Wealth',
  legal: 'Wealthfront (Pty) Ltd trading as Navigate Wealth',
  registration: '2024/071953/07',
  fsp: '54606',
  address:
    'First Floor, Milestone Place Block A, 25 Sovereign Drive, Route 21 Business Park, Pretoria, 0157',
  phone: '+27 12 667 2505',
  email: 'info@navigatewealth.co',
} as const;

export interface Heading {
  heading: string;
  text: string;
}

export const ABOUT_US: Heading[] = [
  {
    heading: 'Who gave this advice',
    text: `${FIRM.name} is an authorised financial services provider, FSP ${FIRM.fsp}. We are independent and not tied to one product provider. That does not mean we looked at every provider: this record lists what we considered.`,
  },
  {
    heading: 'What we earn, and conflicts of interest',
    text: `We may earn a fee that you agree to, commission from the product provider, or both. What we earn from this advice is shown with each recommendation. No fee is ongoing unless this record says so and you accept it. Our conflict of interest policy is at ${SITE}/legal/conflict-of-interest and our full disclosure at ${SITE}/legal/fais-disclosure.`,
  },
];

const FAIS_OMBUD =
  'The FAIS Ombud, for a complaint about financial advice: 012 762 5000, info@faisombud.co.za, www.faisombud.co.za, 125 Dallas Avenue, Waterkloof Glen, Pretoria, 0010. Go to the FAIS Ombud within six months of our final answer.';
const INSURANCE_OMBUD =
  'The National Financial Ombud Scheme, for a complaint about an insurer: 0860 800 900, info@nfosa.co.za, www.nfosa.co.za.';
const PENSION_ADJUDICATOR =
  'The Pension Funds Adjudicator, for a complaint about a retirement fund: www.pfa.org.za.';
const SCHEMES_COUNCIL =
  'The Council for Medical Schemes, for a complaint about a medical scheme: www.medicalschemes.co.za.';

const OMBUDS: Record<AdviceGroup, string[]> = {
  'Risk cover': [INSURANCE_OMBUD],
  Investments: [INSURANCE_OMBUD],
  Retirement: [PENSION_ADJUDICATOR, INSURANCE_OMBUD],
  Health: [SCHEMES_COUNCIL, INSURANCE_OMBUD],
  Business: [INSURANCE_OMBUD, PENSION_ADJUDICATOR],
  'Estate and reviews': [],
};

/** Where a complaint can go, for what this record is about. */
export function ombudsFor(groups: readonly AdviceGroup[]): string[] {
  return [...new Set([FAIS_OMBUD, ...groups.flatMap((group) => OMBUDS[group] ?? [])])];
}

export const COMPLAINTS = `If you are unhappy with this advice, write to ${FIRM.email} or call ${FIRM.phone}. Our complaints procedure is at ${SITE}/legal/complaints-procedure. If our answer does not settle it, you can go to:`;

export const YOUR_RIGHTS: Heading[] = [
  {
    heading: 'Your copy',
    text: 'You receive a copy of this record. We keep ours for at least five years, and you may ask for it at any time.',
  },
  {
    heading: 'Your information',
    text: `We use your personal information to give this advice, to carry it out and to keep this record. Our privacy notice is at ${SITE}/legal/privacy-notice.`,
  },
  {
    heading: 'Your rights stay yours',
    text: 'Nothing in this record, and nothing you sign here, takes away a right you have under the Financial Advisory and Intermediary Services Act or any other law.',
  },
];

export const LIMITS_OPEN =
  'We did not have the information below when this record was made. Without it the advice may fit you less well, so please think carefully about whether it is right for you. If you can fill in any of it, tell us before you go ahead and we will check the advice again.';
export const LIMITS_NONE =
  'We had an answer to every question we ask for this kind of advice. The advice is as good as those answers, so tell us if anything in this record is wrong or has changed.';

export const NOT_OBTAINED = 'Not obtained';
export const NOT_CONFIRMED = 'Not confirmed';
export const COST_NOTE = `Where an amount reads “${NOT_CONFIRMED}”, ask us for it before you sign an application.`;
export const COMPARE_NOTE = `“${NOT_OBTAINED}” means that we do not have that information. Ask for it if it matters to you before you decide.`;

/** What the client chooses between at the end, and what each choice means. */
export const DECISION_WORDS: Record<Exclude<Decision, 'open'>, { choice: string; note: string }> = {
  accepts: {
    choice: 'I accept the advice and want to go ahead.',
    note: '',
  },
  differs: {
    choice: 'I want something different from the advice.',
    note: 'If you choose something other than what we advise, it may not meet your needs or may carry risks that we have not weighed for you. Please take particular care to consider whether it is right for you.',
  },
  declines: {
    choice: 'I do not want to go ahead now.',
    note: 'If you do not go ahead, the need described in this record stays open.',
  },
};

export const CLIENT_CONFIRMS = [
  'The advice in this record was explained to me and I had the chance to ask questions.',
  'What I told my adviser is complete and correct as far as I know.',
  'I have read the costs, the risks and what was not known.',
  'I have received a copy of this record.',
];

export const ADVISER_CONFIRMS =
  'I gave this advice on the information in this record. Within the limits it names, I believe it suits the needs and means of the people it is for.';
