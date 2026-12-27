/**
 * Submissions Routes
 * Navigate Wealth Admin Server
 *
 * Thin dispatcher for the Submissions Manager module. Saving lives in
 * submissions-service.ts, the task that handles a submission in
 * submission-tasks.ts, and what the list adds to each in submission-inbox.ts.
 *
 * Route prefix: /submissions  (mounted in mount-modules.ts)
 *
 * Per §14.2: static maintenance paths are registered before /:id to
 * prevent path collisions.
 *
 * Per §4.2: routes are thin dispatchers — they parse input, call the
 * service, and return responses. Validation schemas live in
 * submissions-validation.ts.
 *
 * ACCESS: `POST /` is public (website forms), except a change request or
 * anything claiming the client portal as its channel: those come only from
 * the signed-in `POST /client-portal/change-requests`. Every other route is
 * `requireAdmin`. They used to be `requireAuth`, which any self-registered
 * client passes — enough to read every lead the website had collected (names,
 * emails, phone numbers, messages, IP addresses), edit or delete them, and send
 * Navigate Wealth-branded "invitation" email to any address through /invite.
 * The admin panel, the only caller, is admin and super_admin only.
 */

import { Hono } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { chooseSubmissionClient, readSubmissionClient } from './submission-client.ts';
import { nameTasks, readInboxClients, readSubmission } from './submission-inbox.ts';
import { isSignUp, listSubmissions, makeTask, openSubmission } from './submission-tasks.ts';
import { submissionsService } from './submissions-service.ts';
import { callerOf, requireClients } from './clients-permission.ts';
import { requireTaskPermission } from './task-permission.ts';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { sendEmail, createEmailTemplate, getFooterSettings } from './email-service.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { escapeHtml, formatZodError } from './shared-validation-utils.ts';
import {
  CreateSubmissionSchema,
  UpdateSubmissionSchema,
  SubmissionClientSchema,
  InviteEmailSchema,
  SubmissionListQuerySchema,
  SIGNED_IN_ONLY_TYPES,
  SIGNED_IN_ONLY_CHANNELS,
} from './submissions-validation.ts';
import type { SubmissionType, SubmissionStatus } from './submissions-service.ts';
import {
  getBlockedEmailDomain,
  getBlockedEmailDomainWarning,
} from '../../../shared/submissions/blockedEmailDomains.ts';
import {
  getBlockedClientIp,
  getBlockedIpAddressWarning,
} from '../../../shared/submissions/blockedIpAddresses.ts';

const log = createModuleLogger('submissions-routes');
const app = new Hono();

// ── POST /submissions/invite ───────────────────────────────────────────────────
// Send a branded invitation email directing a client to a specific form.
// Registered before /:id to prevent path collision (§14.2).
app.post(
  '/invite',
  requireAdmin,
  asyncHandler(async (c) => {
    const body = await c.req.json();

    const parsed = InviteEmailSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }

    const {
      recipientEmail,
      recipientName,
      inviteTypeId,
      formUrl,
      emailSubject,
      emailBody,
      emailButtonLabel,
      personalMessage,
    } = parsed.data;

    const greeting = recipientName ? `Dear ${recipientName},` : 'Dear Client,';

    // Build body content — include personal message if provided
    let bodyContent =
      emailBody || "<p>We'd like to invite you to complete a form on our website.</p>";
    if (personalMessage && personalMessage.trim()) {
      bodyContent = `<p style="padding: 12px 16px; background: #f3f4f6; border-left: 3px solid #6d28d9; border-radius: 4px; margin-bottom: 16px; font-style: italic; color: #374151;">${escapeHtml(personalMessage).replace(/\n/g, '<br />')}</p>${bodyContent}`;
    }

    const footerSettings = await getFooterSettings();

    const html = createEmailTemplate(bodyContent, {
      title: 'Navigate Wealth',
      subtitle: escapeHtml(emailSubject || "You're Invited"),
      greeting: escapeHtml(greeting),
      buttonUrl: formUrl,
      buttonLabel: escapeHtml(emailButtonLabel || 'Get Started'),
      footerNote:
        'This invitation was sent on behalf of Navigate Wealth (FSP 54606). If you did not expect this invitation, you may safely ignore this email.',
      footerSettings,
    });

    const text = `${greeting}\n\nYou've been invited to complete a request on Navigate Wealth.\n\nClick here to get started: ${formUrl}\n\n${personalMessage ? `Personal note: ${personalMessage}\n\n` : ''}Navigate Wealth | FSP 54606 | info@navigatewealth.co`;

    const sent = await sendEmail({
      kind: 'request_invitation',
      to: recipientEmail,
      subject: emailSubject || "You're Invited — Navigate Wealth",
      html,
      text,
    });

    if (!sent) {
      log.error('Failed to send submission invite email', { recipientEmail, inviteTypeId });
      return c.json(
        {
          success: false,
          error: 'Email could not be sent. Please check your email configuration.',
        },
        500,
      );
    }

    log.info('Submission invite email sent', { recipientEmail, inviteTypeId, formUrl });
    return c.json({ success: true, message: 'Invitation sent successfully' });
  }),
);

// ── GET /submissions ───────────────────────────────────────────────────────────
// List all submissions with optional ?type= and ?status= filters
app.get(
  '/',
  requireAdmin,
  asyncHandler(async (c) => {
    const rawQuery = {
      type: c.req.query('type'),
      status: c.req.query('status'),
    };

    // Only parse if at least one filter is present
    const hasFilters = rawQuery.type || rawQuery.status;
    let filters: { type?: SubmissionType; status?: SubmissionStatus } | undefined;

    if (hasFilters) {
      const parsed = SubmissionListQuerySchema.safeParse(rawQuery);
      if (!parsed.success) {
        return c.json(
          { success: false, error: 'Invalid filter parameters', ...formatZodError(parsed.error) },
          400,
        );
      }
      filters = parsed.data;
    }

    const submissions = await nameTasks(await listSubmissions(filters));
    return c.json({ success: true, data: submissions });
  }),
);

// ── GET /submissions/count/new ─────────────────────────────────────────────────
// How many have not been picked up yet, for the nav badge. Sign-ups wait in Applications.
// Registered before /:id to prevent collision
app.get(
  '/count/new',
  requireAdmin,
  asyncHandler(async (c) => {
    const waiting = (await listSubmissions({ status: 'new' })).filter((row) => !isSignUp(row));
    return c.json({ success: true, count: waiting.length });
  }),
);

// ── GET /submissions/clients ───────────────────────────────────────────────────
// Which client each submission is from, for the list. Registered before /:id
app.get(
  '/clients',
  requireAdmin,
  requireClients,
  asyncHandler(async (c) => c.json({ success: true, data: await readInboxClients(callerOf(c)) })),
);

// ── GET /submissions/:id ───────────────────────────────────────────────────────
app.get(
  '/:id',
  requireAdmin,
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ success: false, error: 'Missing id' }, 400);
    const submission = await readSubmission(id);
    if (!submission) {
      return c.json({ success: false, error: 'Submission not found' }, 404);
    }
    return c.json({ success: true, data: submission });
  }),
);

// ── POST /submissions/:id/task ─────────────────────────────────────────────────
// Make the task that handles it, or answer with the one it already has
app.post(
  '/:id/task',
  requireAdmin,
  requireTaskPermission('create'),
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    const submission = await submissionsService.getById(id);
    if (!submission) return c.json({ success: false, error: 'Submission not found' }, 404);
    const { id: taskId, made } = await makeTask(submission, { id: c.get('userId') });
    if (made) log.info('Task made from a submission', { id, taskId });
    return c.json({ success: true, made, data: await readSubmission(id) }, made ? 201 : 200);
  }),
);

// ── /submissions/:id/client ────────────────────────────────────────────────────
// Which client it is from, and a member of staff saying so
app.get(
  '/:id/client',
  requireAdmin,
  requireClients,
  asyncHandler(async (c) => {
    const submission = await submissionsService.getById(c.req.param('id')!);
    if (!submission) return c.json({ success: false, error: 'Submission not found' }, 404);
    return c.json({ success: true, data: await readSubmissionClient(submission, callerOf(c)) });
  }),
);

app.post(
  '/:id/client',
  requireAdmin,
  requireTaskPermission('edit'),
  requireClients,
  asyncHandler(async (c) => {
    const parsed = SubmissionClientSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }
    const id = c.req.param('id')!;
    switch (await chooseSubmissionClient(id, parsed.data.clientId, callerOf(c))) {
      case 'not-found':
        return c.json({ success: false, error: 'Submission not found' }, 404);
      case 'unavailable':
        return c.json({ success: false, error: 'Client unavailable.' }, 404);
      case 'signed-in':
        return c.json({ success: false, error: 'They were signed in when they sent it.' }, 409);
      case 'has-task':
        return c.json({ success: false, error: 'It has a task. Change the client there.' }, 409);
      case 'saved':
        return c.json({ success: true });
    }
  }),
);

// ── POST /submissions ──────────────────────────────────────────────────────────
// Create a new submission — called by source forms on the website.
// This endpoint is intentionally public (no session) so website forms can
// POST without one. Reading and managing submissions is enforced HERE, by
// requireAdmin on every other route — not by the admin UI, which a caller
// can simply skip.
//
// Hardened with:
//   - Zod schema validation
//   - Honeypot field (silent rejection for bots)
//   - Email-based rate limiting (5 per hour per email)
app.post(
  '/',
  asyncHandler(async (c) => {
    const blockedIpAddress = getBlockedClientIp((headerName) => c.req.header(headerName));
    if (blockedIpAddress) {
      log.warn('Blocked public submission from abusive IP address', { blockedIpAddress });
      return c.json(
        {
          success: false,
          error: getBlockedIpAddressWarning(blockedIpAddress),
          warning: true,
          blockedIpAddress,
        },
        403,
      );
    }

    const body = await c.req.json();

    // --- Validate via Zod schema --------------------------------------------------
    const parsed = CreateSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }

    const { type, sourceChannel, payload, submitterName, submitterEmail, website } = parsed.data;

    // A change request names a client and their policy. It comes from the
    // signed-in portal (POST /client-portal/change-requests), which takes the
    // client from the session. Anonymously it could be filed against anyone.
    if (SIGNED_IN_ONLY_TYPES.includes(type) || SIGNED_IN_ONLY_CHANNELS.includes(sourceChannel)) {
      return c.json(
        {
          success: false,
          error: 'Sign in to the client portal to ask for a change to your policy.',
          code: 'SIGN_IN_REQUIRED',
        },
        401,
      );
    }

    // --- Honeypot check (silent rejection — looks like success to bots) ------------
    if (website && website.length > 0) {
      log.info('Honeypot triggered on submission create — likely bot', { type, submitterEmail });
      return c.json(
        {
          success: true,
          data: {
            id: `sub_${Date.now()}_honeypot`,
            type,
            status: 'new',
            submittedAt: new Date().toISOString(),
          },
        },
        201,
      );
    }

    const blockedDomain = submitterEmail ? getBlockedEmailDomain(submitterEmail) : null;
    if (blockedDomain) {
      log.warn('Blocked public submission from scam domain', {
        type,
        submitterEmail,
        blockedDomain,
      });
      return c.json(
        {
          success: false,
          error: getBlockedEmailDomainWarning(blockedDomain),
          warning: true,
          blockedDomain,
        },
        403,
      );
    }

    // --- Rate limit: max 5 submissions per email per hour -------------------------
    if (submitterEmail) {
      const rateLimitKey = `rate_limit:submission:${submitterEmail}`;
      const rateData = await kv.get(rateLimitKey);
      const now = Date.now();
      const oneHour = 60 * 60 * 1000;

      if (rateData && Array.isArray(rateData.timestamps)) {
        const recent = rateData.timestamps.filter((t: number) => now - t < oneHour);
        if (recent.length >= 5) {
          log.info('Submission rate limit exceeded', { submitterEmail, type });
          return c.json(
            {
              success: false,
              error: 'Too many submissions. Please wait a while before trying again.',
            },
            429,
          );
        }
        await kv.set(rateLimitKey, { timestamps: [...recent, now] });
      } else {
        await kv.set(rateLimitKey, { timestamps: [now] });
      }
    }

    const submission = await submissionsService.create({
      type,
      sourceChannel,
      payload,
      submitterName,
      submitterEmail,
    });

    log.info('Submission created', { id: submission.id, type, sourceChannel });
    return c.json({ success: true, data: submission }, 201);
  }),
);

// ── PATCH /submissions/:id ─────────────────────────────────────────────────────
// Update status, notes, assignedTo, or merge into payload
app.patch(
  '/:id',
  requireAdmin,
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ success: false, error: 'Missing id' }, 400);
    const body = await c.req.json();

    const parsed = UpdateSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { success: false, error: 'Validation failed', ...formatZodError(parsed.error) },
        400,
      );
    }

    const { status, notes, assignedTo, payload: payloadUpdate, updatedBy } = parsed.data;
    const current = await openSubmission(id);
    if (!current) return c.json({ success: false, error: 'Submission not found' }, 404);
    if (current.task && status && status !== current.status) {
      return c.json(
        { success: false, error: 'Its task decides this. Open the task to move it on.' },
        409,
      );
    }

    await submissionsService.update(
      id,
      // What the task says is not saved over what staff chose before there was one.
      { status: current.task ? undefined : status, notes, assignedTo, payload: payloadUpdate },
      updatedBy,
    );

    log.info('Submission updated', { id, status });
    return c.json({ success: true, data: await readSubmission(id) });
  }),
);

// ── DELETE /submissions/:id ────────────────────────────────────────────────────
// Hard delete — admin only
app.delete(
  '/:id',
  requireAdmin,
  asyncHandler(async (c) => {
    const id = c.req.param('id')!;
    if (!id) return c.json({ success: false, error: 'Missing id' }, 400);
    await submissionsService.delete(id);
    log.info('Submission deleted', { id });
    return c.json({ success: true });
  }),
);

export default app;
