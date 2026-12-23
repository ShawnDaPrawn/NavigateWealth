/**
 * email-core.ts — SendGrid transport + template/footer engine (Phase 5c).
 * ============================================================================
 *
 * Extracted verbatim from email-service.ts: the lazy SendGrid key, the
 * `sendEmail` transport (with overloads), the HTML/plain-text template builders
 * (createEmailTemplate / createPlainTextEmail), and the footer/template registry
 * (getEmailTemplate / getFooterSettings + DEFAULT_TEMPLATES / DEFAULT_FOOTER_SETTINGS).
 * The domain `send*` helpers in email-service.ts import from here; email-service
 * re-exports this module so the email-service.ts proxy surface is unchanged.
 */
import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { getSesConfig, sendViaSes } from './email-transport-ses.ts';
import { recordEmailDelivery } from './email-delivery-log.ts';
import type { EmailKind } from '../../../shared/email/emailKinds.ts';
import {
  EMAIL_LAYOUT_FOOTER_DEFAULTS,
  renderEmailLayout,
  type EmailLayoutFooter,
} from '../../../shared/email/emailLayout.ts';

const log = createModuleLogger('email-core');

// Lazy accessor — never read env vars at module-load time
let _sendgridApiKey: string | undefined;
function getSendGridApiKey(): string | undefined {
  if (_sendgridApiKey === undefined) {
    _sendgridApiKey = Deno.env.get('SENDGRID_API_KEY') || '';
  }
  return _sendgridApiKey || undefined;
}

/**
 * Which provider actually delivers mail. Every email the platform sends goes
 * through sendEmail() below, so flipping the NW_EMAIL_PROVIDER secret to
 * `ses` moves the whole platform off SendGrid in one step — and flipping it
 * back (or unsetting it) is the instant rollback. Read lazily per send, same
 * deploy-crash constraint as the API key above.
 */
function getEmailProvider(): 'sendgrid' | 'ses' {
  const value = (Deno.env.get('NW_EMAIL_PROVIDER') || 'sendgrid').trim().toLowerCase();
  return value === 'ses' ? 'ses' : 'sendgrid';
}

/** True when the ACTIVE provider has the secrets it needs to deliver mail. */
export function isEmailConfigured(): boolean {
  return getEmailProvider() === 'ses' ? getSesConfig() !== null : Boolean(getSendGridApiKey());
}

const SENDGRID_API_URL = 'https://api.sendgrid.com/v3/mail/send';
const FROM_EMAIL = 'info@navigatewealth.co';
const FROM_NAME = 'Navigate Wealth';

// --- Global Footer Settings ---
// The shape and the defaults live with the layout that prints them
// (src/shared/email/emailLayout.ts), so the admin editor, the previews and the
// sent email all read one definition.
export type EmailFooterSettings = EmailLayoutFooter;

export const DEFAULT_FOOTER_SETTINGS: EmailFooterSettings = EMAIL_LAYOUT_FOOTER_DEFAULTS;

export const KV_FOOTER_KEY = 'email_footer_settings';
export const KV_PREFIX_TEMPLATE = 'email_template:';

export interface EmailTemplate {
  id: string;
  name: string;
  enabled: boolean;
  subject: string;
  title: string;
  subtitle: string;
  greeting: string;
  bodyHtml: string;
  buttonLabel: string;
  buttonUrl: string;
  footerNote: string;
  category?: string;
  isSystem?: boolean;
  createdAt?: string;
}

/** Every email an admin can switch off or reword. Each one has a sender that reads it. */
export const DEFAULT_TEMPLATES: Record<string, EmailTemplate> = {
  new_documents_notification: {
    id: 'new_documents_notification',
    name: 'New Documents Notification',
    enabled: true,
    subject: 'New Documents Uploaded',
    title: 'New Documents Available',
    subtitle: 'Documents have been added to your profile',
    greeting: 'Dear {{ .Name }},',
    bodyHtml:
      '{{ .CustomMessage }}<p>They are attached to this email in a secure, encrypted ZIP file.</p><p><strong>Password:</strong> Your National ID Number</p><p>Please log in to your portal to view them online.</p>',
    buttonLabel: 'Login to Portal',
    buttonUrl: 'https://www.navigatewealth.co/login',
    footerNote: '',
  },
  resend_documents_notification: {
    id: 'resend_documents_notification',
    name: 'Resend Documents Notification',
    enabled: true,
    subject: 'Documents Resent',
    title: 'Documents Resent',
    subtitle: 'Documents have been resent to your profile',
    greeting: 'Dear {{ .Name }},',
    bodyHtml:
      '{{ .CustomMessage }}<p>They are attached to this email in a secure, encrypted ZIP file.</p><p><strong>Password:</strong> Your National ID Number</p><p>Please log in to your portal to view them online.</p>',
    buttonLabel: 'Login to Portal',
    buttonUrl: 'https://www.navigatewealth.co/login',
    footerNote: '',
  },
  client_birthday: {
    id: 'client_birthday',
    name: 'Client Birthday Greeting',
    enabled: true,
    subject: 'Happy Birthday, {{ .FirstName }}!',
    title: 'Happy Birthday',
    subtitle: 'From all of us at Navigate Wealth',
    greeting: 'Dear {{ .FirstName }},',
    bodyHtml:
      '<p>Wishing you a very happy birthday.</p><p>Thank you for the trust you place in us with your financial journey. We hope the year ahead brings you good health, happiness and continued success.</p><p>Enjoy your day.</p><p>Warm regards,<br />The Navigate Wealth Team</p>',
    buttonLabel: '',
    buttonUrl: '',
    footerNote:
      'Navigate Wealth is an authorised financial services provider. You are receiving this because you consented to receive communications from us.',
  },
  signature_request: {
    id: 'signature_request',
    name: 'E-Signature Request',
    enabled: true,
    subject: 'Signature Request: {{ .DocumentName }}',
    title: 'Document Signature Request',
    subtitle: 'Your signature is required',
    greeting: 'Hello {{ .RecipientName }},',
    bodyHtml:
      '<p>{{ .SenderName }} has sent you a document to sign: <strong>{{ .DocumentName }}</strong></p><p>Please click the button below to review and sign the document.</p>',
    buttonLabel: 'Review & Sign Document',
    buttonUrl: '{{ .SigningUrl }}',
    footerNote:
      "This signature request was sent via Navigate Wealth's secure e-signature platform.",
  },
  contact_form_admin: {
    id: 'contact_form_admin',
    name: 'Contact Form — Admin Notification',
    enabled: true,
    subject: 'New Contact Form Submission: {{ .Name }}',
    title: 'New Contact Form Submission',
    subtitle: 'A prospective client has reached out via the website',
    greeting: '',
    bodyHtml:
      '<p>A new enquiry has been submitted via the website contact form. Please review the details below and respond within 24 hours.</p>',
    buttonLabel: 'View Admin Dashboard',
    buttonUrl: 'https://www.navigatewealth.co/admin',
    footerNote: '',
  },
  contact_form_acknowledgment: {
    id: 'contact_form_acknowledgment',
    name: 'Contact Form — Client Acknowledgment',
    enabled: true,
    subject: 'We received your enquiry — Navigate Wealth',
    title: 'Thank You for Reaching Out',
    subtitle: 'We have received your message',
    greeting: 'Dear {{ .Name }},',
    bodyHtml:
      '<p>Thank you for contacting Navigate Wealth. We have received your enquiry and will be in touch with you shortly.</p><p>If your matter is urgent, please do not hesitate to call us directly.</p>',
    buttonLabel: 'Explore Our Services',
    buttonUrl: 'https://www.navigatewealth.co/services',
    footerNote:
      'If you have any immediate questions, contact us at <a href="mailto:info@navigatewealth.co" style="color: #6d28d9;">info@navigatewealth.co</a> or call <a href="tel:+27126672505" style="color: #6d28d9;">012 667 2505</a>.',
  },
  application_invite: {
    id: 'application_invite',
    name: 'Application Invitation',
    enabled: true,
    subject: "You're invited to join Navigate Wealth",
    title: "You're Invited",
    subtitle: 'Create your Navigate Wealth account',
    greeting: 'Dear {{ .Name }},',
    bodyHtml:
      "<p>You have been personally invited to create an account with <strong>Navigate Wealth</strong>, South Africa's trusted independent financial advisory firm.</p><p>Click the button below to set up your account and get started on your financial journey. Our team is ready to assist you every step of the way.</p>",
    buttonLabel: 'Create My Account',
    buttonUrl: '{{ .SetupLink }}',
    footerNote:
      'This invitation was sent on behalf of Navigate Wealth. If you did not expect this invitation, you may safely ignore this email.',
    category: 'onboarding',
    isSystem: true,
  },
  goaml_scan_digest: {
    id: 'goaml_scan_digest',
    name: 'GoAML Morning Digest',
    enabled: true,
    subject: 'GoAML {{ .Status }} — {{ .Date }}',
    title: 'GoAML Morning Digest',
    subtitle: '{{ .Date }}',
    greeting: 'Good morning,',
    bodyHtml:
      '<p>This is the automated morning scan of the FIC goAML portal. New items since yesterday are listed first.</p>',
    buttonLabel: 'Open goAML',
    buttonUrl: 'https://goweb.fic.gov.za/',
    footerNote:
      'This is an automated compliance digest from Navigate Wealth. It is sent to the nominated compliance mailboxes only.',
    category: 'compliance',
    isSystem: true,
  },
};

export async function getEmailTemplate(id: string): Promise<EmailTemplate> {
  const defaultTemplate = DEFAULT_TEMPLATES[id];
  if (!defaultTemplate) {
    throw new Error(`Unknown template ID: ${id}`);
  }

  // Fetch the custom template from KV (written by communication-service)
  const customTemplate = await kv.get(`${KV_PREFIX_TEMPLATE}${id}`);

  // If custom template exists, merge it with default (custom takes precedence)
  // Ensure we handle both cases where it might be a string (legacy) or object
  let templateData = customTemplate;
  if (typeof customTemplate === 'string') {
    try {
      templateData = JSON.parse(customTemplate);
    } catch (e) {
      log.warn(`Failed to parse template data for ${id}`, { error: String(e) });
      templateData = {};
    }
  }

  // Merge default with custom data
  return {
    ...defaultTemplate,
    ...(templateData || {}),
    id, // Ensure ID is preserved
  };
}

export async function getFooterSettings(): Promise<EmailFooterSettings> {
  try {
    const data = await kv.get(KV_FOOTER_KEY);
    if (data) return { ...DEFAULT_FOOTER_SETTINGS, ...data };
  } catch (e) {
    log.warn('Failed to fetch footer settings', { error: String(e) });
  }
  return DEFAULT_FOOTER_SETTINGS;
}

export interface EmailParams {
  to: string;
  cc?: string[]; // Added CC support
  subject: string;
  html: string;
  text?: string;
  attachments?: SendGridAttachment[];
  /** Override the default from identity (e.g. newsletters@ for campaign mail). */
  from?: { email: string; name?: string };
  /** Reply-To identity, when it should differ from the from address. */
  replyTo?: { email: string; name?: string };
  /** Custom SMTP headers (List-Unsubscribe, Message-ID, …) for deliverability. */
  headers?: Record<string, string>;
  /** SendGrid custom_args echoed back in webhooks/analytics. */
  customArgs?: Record<string, string>;
  /**
   * Throw on failure (with the SendGrid response text) instead of returning
   * false. Lets callers classify provider errors (bounce vs transient) the way
   * the legacy positional signature always allowed.
   */
  throwOnError?: boolean;
  /**
   * Abort the provider request after this many milliseconds. Without a
   * deadline a hung provider call has no upper bound, which lets a campaign
   * delivery batch outlive its processor lease and be picked up twice
   * (review finding). Aborting surfaces as a normal retryable failure.
   */
  timeoutMs?: number;
  /** What this email is — required, see EmailMeta. Recorded in the delivery log. */
  kind: EmailKind;
  /** Groups a bulk send's emails into one History row. See EmailMeta. */
  batchId?: string;
  /** The client this email is for, when known. See EmailMeta. */
  clientId?: string;
}

interface SendGridAttachment {
  content: string; // Base64 encoded content
  filename: string;
  type?: string;
  disposition?: string;
}

/**
 * What an email is, for the delivery log. Every send names its kind from the
 * catalogue in src/shared/email/emailKinds.ts; bulk sends also pass a batchId
 * (`newsletter:<id>`, `publication:<id>`) so History shows them as one send.
 */
export interface EmailMeta {
  kind: EmailKind;
  batchId?: string;
  /**
   * The client the email is for. Pass it whenever the send is about one
   * client: a linked client is mailed at a shared address, so the recipient
   * alone cannot put the email in the right client's history.
   */
  clientId?: string;
}

/**
 * Send email via SendGrid (new signature for e-signature system)
 */
export async function sendEmail(params: EmailParams): Promise<boolean>;
/**
 * Send email via SendGrid (legacy signature for backwards compatibility)
 */
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  text: string | undefined,
  attachments: SendGridAttachment[] | undefined,
  meta: EmailMeta,
): Promise<void>;
/**
 * Implementation
 *
 * Every attempt is recorded in the delivery log (email-delivery-log.ts),
 * whichever way it ends, before the caller sees the result.
 */
export async function sendEmail(
  paramsOrTo: EmailParams | string,
  subject?: string,
  html?: string,
  text?: string,
  attachments?: SendGridAttachment[],
  legacyMeta?: EmailMeta,
): Promise<boolean | void> {
  const objectParams = typeof paramsOrTo === 'object' ? paramsOrTo : undefined;
  const meta: EmailMeta = objectParams
    ? { kind: objectParams.kind, batchId: objectParams.batchId, clientId: objectParams.clientId }
    : (legacyMeta as EmailMeta);
  const provider = getEmailProvider();

  // Normalize parameters
  let to: string;
  let cc: string[] | undefined;
  let finalSubject: string;
  let finalHtml: string;
  let finalText: string;
  let finalAttachments: SendGridAttachment[];

  if (typeof paramsOrTo === 'object') {
    // New signature
    to = paramsOrTo.to;
    cc = paramsOrTo.cc;
    finalSubject = paramsOrTo.subject;
    finalHtml = paramsOrTo.html;
    // Improve text generation: remove style/script tags first, then strip tags, then collapse whitespace
    finalText =
      paramsOrTo.text ||
      paramsOrTo.html
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    finalAttachments = paramsOrTo.attachments || [];
  } else {
    // Legacy signature
    to = paramsOrTo;
    finalSubject = subject!;
    finalHtml = html!;
    finalText =
      text ||
      html!
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    finalAttachments = attachments || [];
  }

  const record = (
    status: 'sent' | 'failed',
    extra: { messageId?: string | null; error?: string },
  ) =>
    recordEmailDelivery({
      kind: meta?.kind ?? ('unknown' as EmailKind),
      batchId: meta?.batchId,
      clientId: meta?.clientId,
      to,
      cc,
      subject: finalSubject,
      html: finalHtml,
      text: finalText,
      status,
      provider,
      providerMessageId: extra.messageId,
      error: extra.error,
    });

  const sendgridApiKey = provider === 'sendgrid' ? getSendGridApiKey() : undefined;
  if (provider === 'sendgrid' && !sendgridApiKey) {
    await record('failed', { error: 'SENDGRID_API_KEY not configured' });
    if (objectParams && !objectParams.throwOnError) return false;
    throw new Error('SENDGRID_API_KEY not configured');
  }

  try {
    if (provider === 'ses') {
      const sesConfig = getSesConfig();
      if (!sesConfig) {
        throw new Error(
          'NW_EMAIL_PROVIDER=ses but NW_SES_REGION / NW_SES_ACCESS_KEY_ID / ' +
            'NW_SES_SECRET_ACCESS_KEY are not configured',
        );
      }
      // customArgs are SendGrid-only webhook metadata — dropped on SES.
      await sendViaSes(
        sesConfig,
        {
          from: {
            email: objectParams?.from?.email || FROM_EMAIL,
            name: objectParams?.from?.name || FROM_NAME,
          },
          to,
          cc,
          replyTo: objectParams?.replyTo,
          subject: finalSubject,
          html: finalHtml,
          text: finalText,
          headers: objectParams?.headers,
          attachments: finalAttachments,
        },
        objectParams?.timeoutMs,
      );
      log.info('✅ Email sent successfully via Amazon SES');
      await record('sent', {});
      if (typeof paramsOrTo === 'object') return true;
      return;
    }

    const personalizations: Record<string, unknown> = {
      to: [{ email: to }],
      subject: finalSubject,
    };

    if (cc && cc.length > 0) {
      personalizations.cc = cc.map((email) => ({ email }));
    }

    const body: Record<string, unknown> = {
      personalizations: [personalizations],
      from: {
        email: objectParams?.from?.email || FROM_EMAIL,
        name: objectParams?.from?.name || FROM_NAME,
      },
      content: [
        {
          type: 'text/plain',
          value: finalText,
        },
        {
          type: 'text/html',
          value: finalHtml,
        },
      ],
    };

    // Add attachments if provided
    if (finalAttachments.length > 0) {
      body.attachments = finalAttachments;
    }

    // Optional envelope extensions (campaign mail: custom reply-to,
    // List-Unsubscribe headers, analytics custom_args).
    if (objectParams?.replyTo) {
      body.reply_to = {
        email: objectParams.replyTo.email,
        ...(objectParams.replyTo.name ? { name: objectParams.replyTo.name } : {}),
      };
    }
    if (objectParams?.headers && Object.keys(objectParams.headers).length > 0) {
      body.headers = objectParams.headers;
    }
    if (objectParams?.customArgs && Object.keys(objectParams.customArgs).length > 0) {
      body.custom_args = objectParams.customArgs;
    }

    const timeoutMs = objectParams?.timeoutMs;
    const abort = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
    const response = await fetch(SENDGRID_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sendgridApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      ...(abort ? { signal: abort } : {}),
    });

    if (!response.ok) {
      const error = await response.text();
      log.error('SendGrid error:', error);
      await record('failed', { error: `SendGrid ${response.status}: ${error}` });
      if (objectParams && !objectParams.throwOnError) return false;
      throw new ProviderRejection(`SendGrid error: ${error}`);
    }

    // Log success details
    const messageId = response.headers.get('x-message-id');
    log.info(`✅ Email sent successfully via SendGrid. MessageID: ${messageId || 'unknown'}`);
    await record('sent', { messageId });

    if (typeof paramsOrTo === 'object') return true;
  } catch (error: unknown) {
    log.error('Failed to send email:', error);
    // A SendGrid rejection was recorded where it was read, with its status.
    if (!(error instanceof ProviderRejection)) {
      await record('failed', { error: error instanceof Error ? error.message : String(error) });
    }
    if (objectParams && !objectParams.throwOnError) return false;
    throw error;
  }
}

/** A provider refusal already written to the delivery log; not recorded twice. */
class ProviderRejection extends Error {}

/**
 * Wrap content in the Navigate Wealth email layout (Navigator design).
 *
 * The layout itself — markup, light and dark palettes, the footer — is in
 * src/shared/email/emailLayout.ts, which the admin previews render too.
 * `footerSettings` is the admin's Global Footer; callers load it with
 * `getFooterSettings()`. Without it the layout prints the defaults.
 */
export function createEmailTemplate(
  content: string,
  options: {
    title?: string;
    subtitle?: string;
    greeting?: string;
    buttonUrl?: string;
    buttonLabel?: string;
    unsubscribeLink?: string;
    footerNote?: string;
    footerSettings?: EmailFooterSettings;
    /** Inbox preview line. Defaults to the subtitle, else the opening words. */
    preheader?: string;
    /** Small label over the headline. Defaults to today's date. */
    eyebrow?: string;
    /** Print the button's link under it as text. Defaults to true. */
    buttonFallback?: boolean;
  } = {},
): string {
  return renderEmailLayout({
    bodyHtml: content,
    title: options.title,
    subtitle: options.subtitle,
    greeting: options.greeting,
    buttonUrl: options.buttonUrl,
    buttonLabel: options.buttonLabel,
    buttonFallback: options.buttonFallback,
    footerNote: options.footerNote,
    preheader: options.preheader,
    eyebrow: options.eyebrow,
    unsubscribeUrl: options.unsubscribeLink,
    footer: options.footerSettings,
  });
}

/**
 * Create plain text email with optional unsubscribe link
 */
export function createPlainTextEmail(content: string, unsubscribeLink?: string): string {
  const unsubscribeText = unsubscribeLink ? `\n\n---\nUnsubscribe: ${unsubscribeLink}` : '';

  return `
${content}
${unsubscribeText}

---
© ${new Date().getFullYear()} Navigate Wealth. All rights reserved.
Navigate Wealth | South Africa's Independent Financial Advisory Firm
Wealthfront (Pty) Ltd t/a Navigate Wealth | Authorised Financial Services Provider (FSP No. 54606)
  `.trim();
}
