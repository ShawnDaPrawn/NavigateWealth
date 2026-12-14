/**
 * POST /calculators/report: "Email me my report" on a public calculator.
 *
 * A visitor who has an answer leaves their name and email address, agreeing
 * to the callback form's sentence ("By submitting, you agree to be contacted
 * by Navigate Wealth…"). The route then:
 *
 *   1. works the report out again from the inputs (`report.ts`), refusing
 *      inputs that are not the calculator's or that give no answer;
 *   2. keeps it in Submissions as a `calculator` submission: a lead;
 *   3. emails the report to the visitor, then a short alert to the firm.
 *
 * It answers without a session, so it is held the way the website's other
 * forms are: a honeypot field, the blocked addresses and domains, and a limit
 * per caller and per email address. A request that cannot be a report is
 * refused before it is counted. The email carries nothing the caller typed
 * except their name, which may not hold a link.
 */
import type { Context, Hono } from 'npm:hono';
import { z } from 'zod';
import {
  getBlockedEmailDomain,
  getBlockedEmailDomainWarning,
} from '../../../shared/submissions/blockedEmailDomains.ts';
import {
  extractClientIp,
  getBlockedIpAddress,
  getBlockedIpAddressWarning,
} from '../../../shared/submissions/blockedIpAddresses.ts';
import type { EmailParams } from '../server/email-core.ts';
import type { EmailLayoutFooter } from '../../../shared/email/emailLayout.ts';
import type { RateLimitConfig } from '../server/rateLimiter.ts';
import { retryAfterSeconds } from '../server/retry-after.ts';
import type { CreateSubmissionInput } from '../server/submissions-service.ts';
import { submissionPayload, workOutReport } from './report.ts';
import { firmAlertEmail, visitorReportEmail } from './report-email.ts';

export const FIRM_INBOX = 'info@navigatewealth.co';

/** A few reports an hour from one address: plenty for a person, little for a script. */
export const REPORT_LIMIT_PER_CALLER: RateLimitConfig = {
  maxAttempts: 10,
  windowMs: 60 * 60 * 1000,
  blockDurationMs: 60 * 60 * 1000,
};

/** One inbox receives at most this many reports an hour, whoever asks. */
export const REPORT_LIMIT_PER_EMAIL: RateLimitConfig = {
  maxAttempts: 3,
  windowMs: 60 * 60 * 1000,
  blockDurationMs: 60 * 60 * 1000,
};

const ReportRequestSchema = z.object({
  calculatorId: z.string().max(60),
  values: z.record(z.string().max(60), z.union([z.number(), z.string().max(60), z.boolean()])),
  unanswered: z.array(z.string().max(60)).max(60).default([]),
  name: z
    .string()
    .trim()
    .min(1, 'Your name is needed.')
    .max(80)
    .refine((name) => !/(https?:|www\.|[<>])/i.test(name), 'A name cannot hold a link.'),
  email: z.string().trim().toLowerCase().max(254).email('That email address does not look right.'),
  consent: z.literal(true, { message: 'Agree to be contacted to have the report sent.' }),
  /** The honeypot: people leave it empty. */
  website: z.string().max(500).optional().default(''),
});

export interface ReportAllowance {
  allowed: boolean;
  resetAt: Date;
}

export interface ReportRouteOptions {
  /** Counts a request against its caller's address and against the inbox. */
  allow: (bucket: 'caller' | 'email', key: string) => Promise<ReportAllowance>;
  saveSubmission: (input: CreateSubmissionInput) => Promise<{ id: string }>;
  sendEmail: (params: EmailParams) => Promise<boolean>;
  footer: () => Promise<Partial<EmailLayoutFooter> | null>;
  now?: () => number;
}

const refuse = (c: Context, status: 400 | 403 | 404 | 422, code: string, error: string) =>
  c.json({ success: false, error, code }, status);

export function registerReportRoute(app: Hono, options: ReportRouteOptions): void {
  const now = options.now ?? (() => Date.now());

  app.post('/calculators/report', async (c) => {
    c.header('Cache-Control', 'no-store');
    const parsed = ReportRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return refuse(c, 400, 'VALIDATION_FAILED', issue?.message ?? 'That is not a report request.');
    }
    const request = parsed.data;

    // A bot fills the hidden field. It is told it worked and nothing happens.
    if (request.website.length > 0) return c.json({ success: true, emailed: true });

    const outcome = workOutReport(request.calculatorId, request.values, request.unanswered);
    if (!outcome.ok) {
      const code = outcome.status === 404 ? 'NOT_FOUND' : 'NO_ANSWER';
      return refuse(c, outcome.status, code, outcome.message);
    }

    const address = extractClientIp((name) => c.req.header(name));
    if (getBlockedIpAddress(address)) {
      return refuse(c, 403, 'BLOCKED', getBlockedIpAddressWarning(address ?? ''));
    }
    const blockedDomain = getBlockedEmailDomain(request.email);
    if (blockedDomain) {
      return refuse(c, 403, 'BLOCKED', getBlockedEmailDomainWarning(blockedDomain));
    }

    for (const [bucket, key] of [
      ['caller', address ?? 'unknown'],
      ['email', request.email],
    ] as const) {
      const allowance = await options.allow(bucket, key);
      if (!allowance.allowed) {
        c.header('Retry-After', String(retryAfterSeconds(allowance.resetAt, now())));
        return c.json(
          {
            success: false,
            code: 'RATE_LIMITED',
            error: 'Too many reports asked for. Please try again in an hour.',
          },
          429,
        );
      }
    }

    const { report } = outcome;
    const submission = await options.saveSubmission({
      type: 'calculator',
      sourceChannel: 'website_form',
      payload: submissionPayload(report),
      submitterName: request.name,
      submitterEmail: request.email,
    });

    const footer = await options.footer().catch(() => null);
    const visitorEmail = visitorReportEmail(report, request.name, footer);
    const emailed = await options
      .sendEmail({
        kind: 'calculator_report',
        to: request.email,
        ...visitorEmail,
        from: { email: 'noreply@navigatewealth.co', name: 'Navigate Wealth' },
        replyTo: { email: FIRM_INBOX, name: 'Navigate Wealth' },
      })
      .catch(() => false);

    // The firm hears of every lead, and whether the visitor's email went.
    const alert = firmAlertEmail(
      report,
      { name: request.name, email: request.email },
      { emailed, submissionId: submission.id },
      footer,
    );
    await options
      .sendEmail({ kind: 'calculator_report_alert', to: FIRM_INBOX, ...alert })
      .catch((error: unknown) => {
        console.error('[CALCULATORS] Firm alert did not send:', error);
        return false;
      });

    return c.json({ success: true, emailed });
  });
}
