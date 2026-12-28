/**
 * E-signature emails: the words. Every one is wrapped by `render` below, so the
 * layout (src/shared/email/emailLayout.ts) and the admin's Global Footer reach
 * all of them; no other e-sign file holds email markup
 * (__tests__/esign-email-templates.test.ts checks).
 *
 * The signature request also takes its wording from the admin's "E-Signature
 * Request" template (Communication → Transactional emails).
 *
 * Names, titles, messages and decline reasons are typed by people, some of them
 * outside the firm: they are escaped on their way into HTML.
 *
 * @module esign-email-templates
 */

import {
  createEmailTemplate,
  createPlainTextEmail,
  getEmailTemplate,
  getFooterSettings,
} from './email-core.ts';
import { escapeHtml } from './shared-validation-utils.ts';

export interface EsignEmail {
  html: string;
  text: string;
}

const PORTAL_URL = 'https://www.navigatewealth.co/e-signatures';
const VERIFY_URL = 'https://www.navigatewealth.co/verify';
const PLATFORM_NOTE =
  "This notification was sent via Navigate Wealth's secure e-signature platform.";

// --------------------------------------------------------------------------
// Shared pieces
// --------------------------------------------------------------------------

type LayoutOptions = Omit<NonNullable<Parameters<typeof createEmailTemplate>[1]>, 'footerSettings'>;

/** The one way an e-sign email becomes HTML. */
async function render(bodyHtml: string, options: LayoutOptions): Promise<string> {
  return createEmailTemplate(bodyHtml, { ...options, footerSettings: await getFooterSettings() });
}

function envelopeUrl(envelopeId: string): string {
  return `https://www.navigatewealth.co/admin?module=esign&envelope=${encodeURIComponent(envelopeId)}`;
}

/** South African time: the Edge Function's own clock is UTC. */
function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-ZA', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Johannesburg',
  });
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

const strong = (value: string) => `<strong>${escapeHtml(value)}</strong>`;

const CELL =
  'padding:10px 12px 10px 0;border-bottom:1px solid #ece7de;text-align:left;vertical-align:top;font-size:15px;line-height:22px;';

/** Rows of plain text; the first column is the quiet one. */
function table(rows: string[][], headings?: string[]): string {
  const head = headings
    ? `<tr>${headings.map((h) => `<th style="${CELL}color:#5e6676;font-weight:600;">${escapeHtml(h)}</th>`).join('')}</tr>`
    : '';
  const body = rows
    .map(
      (row) =>
        `<tr>${row.map((cell, i) => `<td style="${CELL}color:${i === 0 ? '#5e6676' : '#0d1626'};">${escapeHtml(cell)}</td>`).join('')}</tr>`,
    )
    .join('');
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:collapse;margin:0 0 20px;">${head}${body}</table>`;
}

/** A quiet box: a label over trusted HTML. */
function panel(label: string, html: string): string {
  return (
    '<table cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:separate;margin:0 0 20px;"><tr>' +
    '<td style="padding:16px 20px;background-color:#f6f4ef;border:1px solid #ece7de;border-radius:4px;font-size:15px;line-height:23px;">' +
    `<strong>${escapeHtml(label)}</strong><br>${html}</td></tr></table>`
  );
}

/** Typed text, with its line breaks kept. */
const typed = (value: string) => escapeHtml(value).replace(/\r?\n/g, '<br>');

const VERIFY_PANEL = panel(
  'Verify this document',
  `You can check the integrity of the attached PDF at any time on our <a href="${VERIFY_URL}">Document Verification</a> page.`,
);

// --------------------------------------------------------------------------
// To signers
// --------------------------------------------------------------------------

/** The signature request. Subject and wording come from the admin's template. */
export async function createSigningInviteEmail(params: {
  signerName: string;
  envelopeTitle: string;
  senderName: string;
  signingLink: string;
  message?: string;
}): Promise<EsignEmail & { subject: string }> {
  const { signerName, envelopeTitle, senderName, signingLink, message } = params;
  const template = await getEmailTemplate('signature_request');

  const values: Record<string, string> = {
    RecipientName: signerName,
    SenderName: senderName,
    DocumentName: envelopeTitle,
    SigningUrl: signingLink,
  };
  const fill = (text: string, asHtml = true) =>
    text.replace(/\{\{ \.(\w+) \}\}/g, (field, name: string) => {
      const value = values[name];
      if (value === undefined) return field;
      return asHtml && name !== 'SigningUrl' ? escapeHtml(value) : value;
    });

  const html = await render(
    fill(template.bodyHtml) + (message ? panel('Message', typed(message)) : ''),
    {
      title: fill(template.title),
      subtitle: fill(template.subtitle),
      greeting: fill(template.greeting),
      // The link is the point of the email, so it survives a cleared field.
      buttonUrl: fill(template.buttonUrl) || signingLink,
      buttonLabel: fill(template.buttonLabel) || 'Review & Sign Document',
      footerNote: fill(template.footerNote),
    },
  );

  const text = createPlainTextEmail(
    [
      `Hello ${signerName},`,
      '',
      `${senderName} has sent you a document to sign: ${envelopeTitle}`,
      ...(message ? ['', `Message: ${message}`] : []),
      '',
      `Review and sign: ${signingLink}`,
    ].join('\n'),
  );

  const subject = fill(template.subject, false).trim() || `Signature Request: ${envelopeTitle}`;
  return { subject, html, text };
}

export async function createSigningReminderEmail(params: {
  signerName: string;
  envelopeTitle: string;
  signingLink: string;
}): Promise<EsignEmail> {
  const { signerName, envelopeTitle, signingLink } = params;
  const html = await render(
    `<p>This is a friendly reminder that ${strong(envelopeTitle)} is still waiting for your signature.</p>` +
      '<p>Please click the button below to review and sign the document at your earliest convenience.</p>',
    {
      title: 'Reminder: Signature Request',
      subtitle: 'Your signature is still required',
      greeting: `Hello ${escapeHtml(signerName)},`,
      buttonUrl: signingLink,
      buttonLabel: 'Review & Sign Document',
      footerNote:
        "This is an automated reminder from Navigate Wealth's secure e-signature platform.",
    },
  );
  const text = createPlainTextEmail(
    `Hello ${signerName},\n\nThis is a friendly reminder that "${envelopeTitle}" is still waiting for your signature.\n\nReview and sign: ${signingLink}`,
  );
  return { html, text };
}

export async function createOTPEmail(params: {
  signerName: string;
  otp: string;
  envelopeTitle: string;
  expiresInMinutes: number;
}): Promise<EsignEmail> {
  const { signerName, otp, envelopeTitle, expiresInMinutes } = params;
  const html = await render(
    `<p>Your verification code for signing ${strong(envelopeTitle)} is:</p>` +
      '<table cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:separate;margin:0 0 20px;"><tr>' +
      `<td align="center" style="padding:20px;background-color:#f6f4ef;border:1px solid #ece7de;border-radius:4px;font-size:32px;line-height:40px;font-weight:700;letter-spacing:8px;color:#0d1626;">${escapeHtml(otp)}</td>` +
      '</tr></table>' +
      `<p>This code expires in <strong>${expiresInMinutes} minutes</strong>. If you did not request this code, please ignore this email.</p>`,
    {
      title: 'Verification Code',
      subtitle: escapeHtml(envelopeTitle),
      greeting: `Hello ${escapeHtml(signerName)},`,
      footerNote:
        "This verification code was sent via Navigate Wealth's secure e-signature platform.",
    },
  );
  const text = createPlainTextEmail(
    `Hello ${signerName},\n\nYour verification code for signing "${envelopeTitle}" is: ${otp}\n\n` +
      `This code expires in ${expiresInMinutes} minutes.\nIf you did not request this code, please ignore this email.`,
  );
  return { html, text };
}

export async function createRecallEmail(params: {
  signerName: string;
  envelopeTitle: string;
}): Promise<EsignEmail> {
  const { signerName, envelopeTitle } = params;
  const html = await render(
    `<p>The signature request for ${strong(envelopeTitle)} has been recalled by the sender.</p>` +
      '<p>No action is required from you. If you have any questions, please contact Navigate Wealth directly.</p>',
    {
      title: 'Signature Request Recalled',
      subtitle: 'No action is required from you',
      greeting: `Hello ${escapeHtml(signerName)},`,
      footerNote: PLATFORM_NOTE,
    },
  );
  const text = createPlainTextEmail(
    `Hello ${signerName},\n\nThe signature request for "${envelopeTitle}" has been recalled by the sender.\n\n` +
      'No action is required from you. If you have any questions, please contact Navigate Wealth directly.',
  );
  return { html, text };
}

export async function createSigningCompleteEmail(params: {
  signerName: string;
  envelopeTitle: string;
  /** Left out for somebody who only gets a copy: they signed nothing. */
  signedAt?: string | null;
  certificateAvailable: boolean;
  /** A client finds the document in the portal. Anybody else has only this email. */
  isClient: boolean;
}): Promise<EsignEmail> {
  const { signerName, envelopeTitle, signedAt, certificateAvailable, isClient } = params;
  const html = await render(
    `<p>The document ${strong(envelopeTitle)} has been fully executed. All required signatures were collected.</p>` +
      (signedAt ? `<p>Your signature was recorded on ${strong(formatDate(signedAt))}.</p>` : '') +
      (certificateAvailable
        ? '<p>A completion certificate has been generated and is included with the attached document.</p>'
        : '') +
      '<p>A copy of the completed document is attached to this email for your records.</p>' +
      VERIFY_PANEL,
    {
      title: 'Document Completed',
      subtitle: escapeHtml(envelopeTitle),
      greeting: `Hello ${escapeHtml(signerName)},`,
      ...(isClient && { buttonUrl: PORTAL_URL, buttonLabel: 'View in Portal' }),
      footerNote: PLATFORM_NOTE,
    },
  );
  const text = createPlainTextEmail(
    `Hello ${signerName},\n\nThe document "${envelopeTitle}" has been fully executed.\n` +
      (signedAt ? `Your signature was recorded on ${formatDate(signedAt)}.\n` : '') +
      (certificateAvailable
        ? '\nA completion certificate is included with the attached document.\n'
        : '') +
      `\nA copy of the completed document is attached to this email.\n\n${isClient ? `View in portal: ${PORTAL_URL}\n\n` : ''}Verify document integrity: ${VERIFY_URL}`,
  );
  return { html, text };
}

// --------------------------------------------------------------------------
// To the sender (staff)
// --------------------------------------------------------------------------

/** A colleague whose name is not on file is greeted without one. */
const hello = (name: string) => (name ? `Hello ${name},` : 'Hello,');

export async function createEnvelopeCompleteEmail(params: {
  senderName: string;
  envelopeId: string;
  envelopeTitle: string;
  completedAt: string;
  signers: Array<{ name: string; signedAt: string }>;
}): Promise<EsignEmail> {
  const { senderName, envelopeId, envelopeTitle, completedAt, signers } = params;
  const html = await render(
    `<p>All signatures have been collected for ${strong(envelopeTitle)}. The document was completed on ${strong(formatDate(completedAt))}.</p>` +
      table(
        signers.map((s) => [s.name, formatDate(s.signedAt)]),
        ['Signer', 'Signed at'],
      ) +
      '<p>A copy of the fully executed document with a completion certificate is attached to this email. You can also download it from the envelope.</p>' +
      VERIFY_PANEL,
    {
      title: 'Document Completed',
      subtitle: escapeHtml(envelopeTitle),
      greeting: escapeHtml(hello(senderName)),
      buttonUrl: envelopeUrl(envelopeId),
      buttonLabel: 'Open Envelope',
      footerNote: PLATFORM_NOTE,
    },
  );
  const text = createPlainTextEmail(
    `${hello(senderName)}\n\nAll signatures have been collected for "${envelopeTitle}".\nCompleted: ${formatDate(completedAt)}\n\nSigners:\n` +
      signers.map((s) => `  - ${s.name} (signed ${formatDate(s.signedAt)})`).join('\n') +
      `\n\nOpen envelope: ${envelopeUrl(envelopeId)}\n\nVerify document integrity: ${VERIFY_URL}`,
  );
  return { html, text };
}

export async function createSigningProgressEmail(params: {
  signerName: string;
  envelopeId: string;
  envelopeTitle: string;
  signedCount: number;
  totalSigners: number;
  signingMode: string;
}): Promise<EsignEmail> {
  const { signerName, envelopeId, envelopeTitle, signedCount, totalSigners, signingMode } = params;
  const html = await render(
    `<p>${strong(signerName)} has signed ${strong(envelopeTitle)}.</p>` +
      table([
        ['Progress', `${signedCount} of ${plural(totalSigners, 'signer')} completed`],
        ['Signing order', signingMode === 'sequential' ? 'Sequential' : 'Parallel'],
      ]),
    {
      title: 'Signing Progress',
      subtitle: `${signedCount} of ${totalSigners} signed`,
      buttonUrl: envelopeUrl(envelopeId),
      buttonLabel: 'Open Envelope',
      footerNote: PLATFORM_NOTE,
    },
  );
  const text = createPlainTextEmail(
    `${signerName} has signed "${envelopeTitle}". Progress: ${signedCount} of ${plural(totalSigners, 'signer')} completed.\n\nOpen envelope: ${envelopeUrl(envelopeId)}`,
  );
  return { html, text };
}

export async function createDeclinedEmail(params: {
  signerName: string;
  signerEmail: string;
  envelopeId: string;
  envelopeTitle: string;
  reason?: string;
}): Promise<EsignEmail> {
  const { signerName, signerEmail, envelopeId, envelopeTitle, reason } = params;
  const html = await render(
    `<p>${strong(signerName)} (${escapeHtml(signerEmail)}) has declined to sign ${strong(envelopeTitle)}.</p>` +
      (reason ? panel('Reason provided', typed(reason)) : '<p>No reason was provided.</p>') +
      '<p>The envelope status has been updated to <strong>Declined</strong>. Nobody can sign it any more. You can prepare a new one if needed.</p>',
    {
      title: 'Document Declined',
      subtitle: escapeHtml(envelopeTitle),
      buttonUrl: envelopeUrl(envelopeId),
      buttonLabel: 'Open Envelope',
      footerNote: PLATFORM_NOTE,
    },
  );
  const text = createPlainTextEmail(
    `${signerName} (${signerEmail}) has declined to sign "${envelopeTitle}". ${reason ? `Reason: ${reason}` : 'No reason provided.'}\n\nOpen envelope: ${envelopeUrl(envelopeId)}`,
  );
  return { html, text };
}

export async function createEnvelopeExpiredEmail(params: {
  senderName: string;
  envelopeId: string;
  envelopeTitle: string;
  expiredAt: string;
  signedCount: number;
  totalSigners: number;
  pendingSigners: string;
}): Promise<EsignEmail> {
  const { senderName, envelopeId, envelopeTitle, expiredAt, signedCount, totalSigners } = params;
  const { pendingSigners } = params;
  const html = await render(
    '<p>The following envelope has expired because it was not fully signed before the deadline:</p>' +
      table([
        ['Document', envelopeTitle],
        ['Expired at', formatDate(expiredAt)],
        ['Signed', `${signedCount} of ${totalSigners}`],
        ...(pendingSigners ? [['Pending', pendingSigners]] : []),
      ]) +
      '<p>You may create a new envelope if the document still needs to be signed.</p>',
    {
      title: 'Envelope Expired',
      subtitle: escapeHtml(envelopeTitle),
      greeting: escapeHtml(hello(senderName)),
      buttonUrl: envelopeUrl(envelopeId),
      buttonLabel: 'Open Envelope',
      footerNote: PLATFORM_NOTE,
    },
  );
  const text = createPlainTextEmail(
    `${hello(senderName)}\n\nEnvelope "${envelopeTitle}" has expired. ${signedCount} of ${plural(totalSigners, 'signer')} completed. Pending: ${pendingSigners || 'none'}.\n\nOpen envelope: ${envelopeUrl(envelopeId)}`,
  );
  return { html, text };
}

export async function createStuckEnvelopeEmail(params: {
  senderName: string;
  envelopeId: string;
  envelopeTitle: string;
  days: number;
  signerCount: number;
}): Promise<EsignEmail> {
  const { senderName, envelopeId, envelopeTitle, days, signerCount } = params;
  const sentAgo = `${plural(days, 'day')} ago`;
  const unopened =
    signerCount === 1
      ? 'the signer has not opened it yet'
      : `none of the ${signerCount} signers has opened it yet`;
  const html = await render(
    `<p>You sent ${strong(envelopeTitle)} ${sentAgo} and ${unopened}.</p>` +
      "<p>Common next steps: resend the invite, verify the recipient's email address, or void the envelope if it is no longer needed.</p>",
    {
      title: 'Envelope Still Unopened',
      subtitle: escapeHtml(envelopeTitle),
      greeting: escapeHtml(hello(senderName)),
      buttonUrl: envelopeUrl(envelopeId),
      buttonLabel: 'Open Envelope',
      footerNote: PLATFORM_NOTE,
    },
  );
  const text = createPlainTextEmail(
    `${hello(senderName)}\n\nYou sent "${envelopeTitle}" ${sentAgo} and ${unopened}.\n\n` +
      `Consider sending a reminder, checking the recipient email, or voiding the envelope if it is no longer needed.\n\nOpen envelope: ${envelopeUrl(envelopeId)}`,
  );
  return { html, text };
}

const EVENT_LABELS: Record<string, string> = {
  'signer.signed': 'Signed',
  'signer.declined': 'Declined',
  'signer.viewed': 'Viewed',
  'envelope.completed': 'Completed',
  'envelope.expired': 'Expired',
  'envelope.recalled': 'Recalled',
  'envelope.stuck': 'Unopened',
};

export async function createDigestEmail(
  entries: Array<{ event: string; envelopeTitle: string; queued_at: string }>,
): Promise<EsignEmail> {
  const count = plural(entries.length, 'event');
  const label = (event: string) => EVENT_LABELS[event] ?? event;
  const html = await render(
    `<p>You have ${count} from the past 24 hours.</p>` +
      table(
        entries.map((e) => [label(e.event), e.envelopeTitle, formatDate(e.queued_at)]),
        ['Event', 'Document', 'When'],
      ),
    {
      title: 'E-Signature Digest',
      subtitle: count,
      buttonUrl: 'https://www.navigatewealth.co/admin?module=esign',
      buttonLabel: 'Open E-Signature',
      footerNote: 'Change delivery preferences in E-Signature → Settings → Notifications.',
    },
  );
  const text = createPlainTextEmail(
    `E-signature digest (${count})\n\n` +
      entries
        .map((e) => `- [${label(e.event)}] ${e.envelopeTitle} (${formatDate(e.queued_at)})`)
        .join('\n') +
      '\n\nChange preferences in E-Signature → Settings → Notifications.',
  );
  return { html, text };
}
