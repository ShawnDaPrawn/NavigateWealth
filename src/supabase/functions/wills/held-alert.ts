/**
 * Telling someone that a will is waiting for an adviser.
 *
 * A will the rules hold is drafted and then waits, and its owner is told an
 * adviser is reading it. This makes that true without anyone having to look:
 * when a draft ends held, the client's adviser is emailed, or the practice
 * mailbox when nobody is assigned. The email links to the will's page in the
 * admin's Wills tab, where it is read and released.
 *
 * Only an admin can open that tab. An adviser who is not an admin could not
 * follow the link, so for their clients the email goes to the practice, and
 * says whose client it is.
 *
 * WHAT THE EMAIL SAYS
 * A mailbox is read on phones and forwarded. So the email gives the client's
 * name and how many things held the will, and nothing else: the reasons say
 * things like "An heir cannot manage their own affairs", and they stay on the
 * will's page, behind the sign-in, with the will.
 *
 * A failed email never fails the draft. It is logged, the delivery log keeps
 * the attempt, and the will is on the Wills tab, with its count, either way.
 */
import { SITE_ORIGIN } from '../../../utils/siteOrigin.ts';
import {
  PRACTICE,
  recipientFor as findRecipient,
  type Recipient,
} from '../server/client-adviser-recipient.ts';
import {
  createEmailTemplate,
  getFooterSettings,
  isEmailConfigured,
  sendEmail,
} from '../server/email-core.ts';
import { escapeHtml } from '../server/shared-validation-utils.ts';
import type { StoredWill } from './store.ts';

/** Tells someone a will is held. Never rejects. */
export type TellAdviser = (will: StoredWill) => Promise<void>;

/** The held will's page in the admin. */
export const heldWillUrl = (willId: string) =>
  `${SITE_ORIGIN}/admin?${new URLSearchParams({
    module: 'ai-management',
    tab: 'wills',
    will: willId,
  }).toString()}`;

export interface HeldWillEmail {
  to: string;
  subject: string;
  /** The body, before it is wrapped in the email layout. */
  content: string;
  greeting: string;
  text: string;
  buttonUrl: string;
  buttonLabel: string;
}

const paragraph = (line: string) => `<p style="margin:0 0 14px 0;">${escapeHtml(line)}</p>`;

const firstName = (name: string) => name.split(/\s+/)[0] ?? '';

/** What the email says, and to whom. */
export function heldWillEmail(will: StoredWill, adviser: Recipient): HeldWillEmail {
  // An adviser who cannot open the Wills tab is told nothing they cannot act
  // on: the practice is, and is told whose client it is.
  const to = adviser.id && !adviser.isAdmin ? PRACTICE : adviser;
  const clientName = will.answers.testator.fullName.trim() || 'A client';
  const reasons = will.assessment.issues.filter((issue) => issue.severity === 'review').length;
  const held =
    reasons === 1
      ? 'One thing in their answers needs an adviser'
      : `${reasons} things in their answers need an adviser`;
  const lines = [
    `${clientName} has drafted their will in the will builder. ${held}, so the will is waiting for you and they cannot read it yet.`,
    ...(to.id
      ? []
      : adviser.id
        ? [
            `Their adviser${adviser.name ? `, ${adviser.name},` : ''} cannot open the Wills tab, so this came to the practice mailbox.`,
          ]
        : ['No adviser is assigned to this client, so this came to the practice mailbox.']),
    'What held it, and the will itself, are on its page in the Wills tab of AI Management. Issuing it from there releases it to them.',
    'They have been told an adviser is reading it.',
  ];
  const buttonUrl = heldWillUrl(will.id);
  const buttonLabel = 'Open the will';
  return {
    to: to.email,
    subject: `${clientName}'s will is waiting for an adviser`,
    content: lines.map(paragraph).join(''),
    greeting: to.name ? `Hi ${escapeHtml(firstName(to.name))},` : 'Hi,',
    text: [...lines, `${buttonLabel}: ${buttonUrl}`].join('\n\n'),
    buttonUrl,
    buttonLabel,
  };
}

export interface TellAdviserOptions {
  /** Finds the client's adviser. A test passes its own. */
  recipientFor?: (clientId: string) => Promise<Recipient>;
  /** Sends the email and says whether it went. A test collects it. */
  send?: (email: HeldWillEmail) => Promise<boolean>;
}

async function sendHeldWillEmail(email: HeldWillEmail): Promise<boolean> {
  if (!isEmailConfigured()) return false;
  const html = createEmailTemplate(email.content, {
    title: 'A will is waiting for you',
    greeting: email.greeting,
    buttonUrl: email.buttonUrl,
    buttonLabel: email.buttonLabel,
    footerSettings: await getFooterSettings(),
  });
  return sendEmail({
    kind: 'will_held_alert',
    to: email.to,
    subject: email.subject,
    html,
    text: email.text,
    // No `clientId`: that files an email under "sent to this client" in
    // their history, and this one goes to staff.
    timeoutMs: 15_000,
  });
}

export function createTellAdviser(options: TellAdviserOptions = {}): TellAdviser {
  const recipientFor = options.recipientFor ?? findRecipient;
  const send = options.send ?? sendHeldWillEmail;
  return async (will) => {
    try {
      const adviser = await recipientFor(will.userId).catch((error: unknown) => {
        console.warn(
          `[WILLS] no adviser found for held will ${will.id}, telling the practice:`,
          error instanceof Error ? error.message : error,
        );
        return PRACTICE;
      });
      const sent = await send(heldWillEmail(will, adviser));
      if (!sent) {
        console.warn(
          `[WILLS] held will ${will.id}: the adviser was not emailed; it is on the Wills tab`,
        );
      }
    } catch (error: unknown) {
      console.error(
        `[WILLS] held will ${will.id}: emailing the adviser failed; it is on the Wills tab:`,
        error instanceof Error ? error.message : error,
      );
    }
  };
}
