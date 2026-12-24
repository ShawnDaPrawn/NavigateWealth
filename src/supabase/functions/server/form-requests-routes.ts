/**
 * Form requests: a form from the form builder sent to a client to fill in from
 * a link, and the answers they send back.
 *
 *   POST /form-requests             admin: make a link for a form
 *   GET  /form-requests/:id         public: the form behind a link
 *   POST /form-requests/:id/submit  public: the client's answers
 *
 * The two public routes are the client request page (/requests/:id on the
 * site). The client is not signed in: the link's id is the capability, made
 * by the database from a CSPRNG. A link takes one submission, stops working
 * after LINK_DAYS, and the answers kept are only those the form asks
 * (`shared/forms/formAnswers.ts`). The public read returns the form's
 * questions and the recipient's name, never the answers or the client's id.
 */

import { Hono, type Context } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import { requireAdmin } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { formatZodError } from './shared-validation-utils.ts';
import { AdminAuditService } from './admin-audit-service.ts';
import { checkIpOnlyRateLimit, FORM_REQUEST_IP_LIMIT_PER_HOUR } from './public-form-rate-limit.ts';
import { clientProfileId, clientProfiles } from './repositories/client-adviser-repository.ts';
import {
  findFormRequest,
  getForm,
  insertFormRequest,
  submitFormRequest,
  type FormRequestRow,
} from './repositories/form-requests-repository.ts';
import { cleanFormAnswers, formAnswerSlots } from '../../../shared/forms/formAnswers.ts';

const app = new Hono();
const log = createModuleLogger('form-requests');

/** How long a link stays open. */
export const LINK_DAYS = 30;
/** The largest submission read, before the answers are checked. */
export const MAX_SUBMISSION_BYTES = 512 * 1024;

const CreateSchema = z.object({
  resourceId: z.string().trim().min(1).max(200),
  clientId: z.uuid().optional(),
  recipientName: z.string().trim().min(1).max(200),
  recipientEmail: z.string().trim().email().max(320).optional(),
});

/** Sent and not yet past its date. */
function isOpen(row: FormRequestRow, now: number): boolean {
  return row.status === 'sent' && Date.parse(row.expires_at) > now;
}

function closed(c: Context) {
  return c.json(
    { success: false, code: 'LINK_CLOSED', error: 'This link has expired or been withdrawn.' },
    410,
  );
}

function notFound(c: Context) {
  return c.json({ success: false, error: 'Form request not found' }, 404);
}

/**
 * POST /form-requests — make a link for a form, for a client or someone
 * named. The form's blocks are copied in as they are saved now.
 */
app.post(
  '/',
  requireAdmin,
  asyncHandler(async (c) => {
    const userId = c.get('userId') as string;
    const parsed = CreateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', ...formatZodError(parsed.error) }, 400);
    }
    const { resourceId, clientId, recipientName, recipientEmail } = parsed.data;

    const form = await getForm(resourceId);
    if (!form) return c.json({ error: 'Form not found' }, 404);
    if (form.category === 'Letters' || form.status === 'archived') {
      return c.json({ error: 'Only a form in use can be sent to fill in.' }, 409);
    }
    const blocks = Array.isArray(form.blocks) ? form.blocks : [];
    if (formAnswerSlots(blocks).size === 0) {
      return c.json({ error: 'This form asks no questions, so there is nothing to fill in.' }, 409);
    }
    if (clientId && !(await clientProfiles.get(clientProfileId(clientId)))) {
      return c.json({ error: 'Client not found' }, 404);
    }

    const expires = new Date(Date.now() + LINK_DAYS * 24 * 60 * 60 * 1000);
    const row = await insertFormRequest({
      resource_id: resourceId,
      form_name: (form.title || 'Form').slice(0, 300),
      blocks,
      client_id: clientId ?? null,
      recipient_name: recipientName,
      recipient_email: recipientEmail ?? null,
      created_by: userId,
      expires_at: expires.toISOString(),
    });

    log.info('Form request made', { formRequestId: row.id, resourceId });
    AdminAuditService.record({
      actorId: userId,
      actorRole: 'admin',
      category: 'communication',
      action: 'form_request_sent',
      summary: `Form sent to fill in: ${row.form_name}`,
      severity: 'info',
      entityType: 'form_request',
      entityId: row.id,
      metadata: { resourceId, clientId: clientId ?? null },
    }).catch(() => {});

    return c.json({ success: true, request: { id: row.id, expiresAt: row.expires_at } }, 201);
  }),
);

/**
 * GET /form-requests/:id — PUBLIC (capability link). The form's questions for
 * an open link; only that it was sent back for a submitted one.
 */
app.get(
  '/:id',
  asyncHandler(async (c) => {
    c.header('Cache-Control', 'no-store');
    const row = await findFormRequest(c.req.param('id')!);
    if (!row) return notFound(c);
    const base = { id: row.id, formName: row.form_name, recipientName: row.recipient_name };
    if (row.status === 'submitted') {
      return c.json({
        success: true,
        request: { ...base, status: 'submitted', submittedAt: row.submitted_at },
      });
    }
    if (!isOpen(row, Date.now())) return closed(c);
    return c.json({
      success: true,
      request: { ...base, status: 'sent', expiresAt: row.expires_at, blocks: row.blocks },
    });
  }),
);

/**
 * POST /form-requests/:id/submit — PUBLIC (capability link). Stores the
 * client's answers once. Answers to questions the form does not ask are left
 * out; one of the wrong kind or size refuses the submission.
 */
app.post(
  '/:id/submit',
  asyncHandler(async (c) => {
    c.header('Cache-Control', 'no-store');
    const limit = await checkIpOnlyRateLimit(
      'form-request',
      (name) => c.req.header(name),
      FORM_REQUEST_IP_LIMIT_PER_HOUR,
    );
    if (!limit.allowed) {
      return c.json({ success: false, error: 'Too many submissions. Try again later.' }, 429);
    }

    const text = await c.req.text();
    if (text.length > MAX_SUBMISSION_BYTES) {
      return c.json({ success: false, error: 'The answers are too large to send.' }, 413);
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return c.json({ success: false, error: 'The answers could not be read.' }, 400);
    }

    const row = await findFormRequest(c.req.param('id')!);
    if (!row) return notFound(c);
    if (row.status === 'submitted') {
      return c.json(
        { success: false, code: 'ALREADY_SUBMITTED', error: 'This form was already sent.' },
        409,
      );
    }
    if (!isOpen(row, Date.now())) return closed(c);

    const responses = (body as { responses?: unknown } | null)?.responses;
    const cleaned = cleanFormAnswers(row.blocks, responses);
    if ('error' in cleaned) return c.json({ success: false, error: cleaned.error }, 400);

    const stored = await submitFormRequest(row.id, cleaned.answers, new Date().toISOString());
    if (!stored) {
      // Another tab got there first, or the link closed between the read and the write.
      const now = await findFormRequest(row.id);
      if (now?.status === 'submitted') {
        return c.json(
          { success: false, code: 'ALREADY_SUBMITTED', error: 'This form was already sent.' },
          409,
        );
      }
      return closed(c);
    }

    log.info('Form request submitted', {
      formRequestId: row.id,
      answers: Object.keys(cleaned.answers).length,
    });
    return c.json({ success: true });
  }),
);

export default app;
