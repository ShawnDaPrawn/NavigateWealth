/**
 * POST /wills/drafts/:id/issue          makes the drafted will the document to sign
 * GET  /wills/drafts/:id/document.pdf   the issued will, exactly as it was stored
 *
 * A drafted will is text, and its preview is marked as a draft. Issuing it
 * makes the document of record: the same pages, without the draft mark,
 * carrying a verification code on every one. The file is stored once and its
 * SHA-256 is written beside the code, so a copy can be told from the will that
 * was issued, and the will is never made again from the answers
 * (docs/GUIDELINES.md §25.4).
 *
 * WHO MAY ISSUE
 * A will that is `ready` is issued by the person it belongs to, or by an admin
 * for them. A will that is held for an adviser is issued by an admin only:
 * that is how it is released to the client.
 *
 * ONCE
 * A will is issued once. Asking again answers with the issue that exists, so a
 * second press of the button, or a retry after a dropped connection, changes
 * nothing. Two requests at the same moment each make a file, one of them
 * records it, and the other removes its own.
 *
 * A file is removed only when the database has said its record was not
 * written. When no answer comes back the record may have been written, so the
 * file stays: a file no record points at costs nothing, and a record whose
 * file is gone is a will nobody can download.
 *
 * Issuing is not signing. The client prints the document and signs it with
 * two witnesses; until then it is no will.
 */
import type { Hono } from 'npm:hono';

import { AdminAuditService, type AuditLogInput } from '../server/admin-audit-service.ts';
import { attachmentHeader } from '../server/file-name-header.ts';
import { scheduleRuntimeServerIssue } from '../server/quality-issues-runtime-server.ts';
import { caller, notSignedIn, UUID, willNotFound } from './caller.ts';
import { IssueUnconfirmedError, maySee, type IssueOutcome, type WillStore } from './store.ts';
import { newVerificationCode } from './verification-code.ts';
import { willFilePath, type WillFiles } from './will-files.ts';
import { renderWillPdf, UnprintableTextError } from './will-pdf.ts';
import { willView } from './will-view.ts';

/** Where the holder of the paper checks its code, as each page says it. */
export const VERIFY_AT = 'www.navigatewealth.co/verify';

/**
 * A code that another will already has is tried again with a new one. With
 * sixty bits in a code this does not happen; the bound is for a broken source
 * of codes, so that it fails instead of looping.
 */
const ATTEMPTS = 3;

export interface IssueRouteOptions {
  store: WillStore;
  files: WillFiles;
  now?: () => number;
  /** A test passes its own, to meet a code that is taken. */
  newCode?: () => string;
  /** The audit trail. Its own failure never fails the request. */
  record?: (entry: AuditLogInput) => unknown;
  /** Sends an issued will that could not be served to the issues dashboard. */
  report?: (error: Error, request: { requestId?: string; userId: string }) => void;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function registerIssueRoutes(app: Hono, options: IssueRouteOptions): void {
  const { store, files } = options;
  const now = options.now ?? (() => Date.now());
  const newCode = options.newCode ?? newVerificationCode;
  const record = options.record ?? ((entry) => AdminAuditService.record(entry));
  const report =
    options.report ??
    ((error, request) =>
      void scheduleRuntimeServerIssue({
        error,
        path: '/wills/drafts/:id/document.pdf',
        method: 'GET',
        statusCode: 500,
        ...request,
      }));

  /** A file that was stored and then not recorded is nobody's will. */
  const discard = async (path: string) => {
    try {
      await files.remove(path);
    } catch (error: unknown) {
      console.warn(
        `[WILLS] an unrecorded file was left at ${path}:`,
        error instanceof Error ? error.message : error,
      );
    }
  };

  app.post('/wills/drafts/:id/issue', async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    const id = c.req.param('id');
    if (!UUID.test(id)) return willNotFound(c);

    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const will = await store.get(id);
      if (!will || !maySee(will, who)) return willNotFound(c);

      if (will.status === 'issued') return c.json(willView(will, who));
      if ((will.status !== 'ready' && will.status !== 'held_for_review') || !will.will) {
        return c.json(
          {
            error: 'This will has not been drafted',
            code: 'WILL_NOT_DRAFTED',
            status: will.status,
          },
          409,
        );
      }
      if (will.status === 'held_for_review' && !who.isAdmin) {
        return c.json(
          { error: 'An adviser is reading this will first', code: 'WILL_HELD_FOR_REVIEW' },
          409,
        );
      }

      const code = newCode();
      let file: Uint8Array<ArrayBuffer>;
      let pages: number;
      try {
        const pdf = await renderWillPdf(will.will, {
          testatorName: will.answers.testator.fullName,
          createdAt: new Date(now()),
          issue: { code, verifyAt: VERIFY_AT },
        });
        // A copy with a buffer of its own, which is what a digest is typed to take.
        file = new Uint8Array(pdf.bytes);
        pages = pdf.pages;
      } catch (error: unknown) {
        if (!(error instanceof UnprintableTextError)) throw error;
        return c.json(
          {
            error:
              'This will has characters that cannot be printed yet. An adviser will finish it.',
            code: 'WILL_NOT_PRINTABLE',
            characters: error.characters,
          },
          422,
        );
      }

      const path = willFilePath(will.userId, will.id, code);
      await files.put(path, file);
      let outcome: IssueOutcome;
      try {
        outcome = await store.issue(id, will.status, {
          code,
          issuedBy: who.id,
          sha256: await sha256Hex(file),
          path,
          bytes: file.length,
          pages,
        });
      } catch (error: unknown) {
        // The database refused the record, so nothing points at the file.
        if (!(error instanceof IssueUnconfirmedError)) {
          await discard(path);
          throw error;
        }
        // No answer came back, so the record may have been written. If the
        // will now reads as issued with this file, it was. If not, it may
        // still be on its way, and the file is left where it is: a file no
        // record points at costs nothing, and a record whose file is gone is
        // a will nobody can download.
        const after = await store.get(id).catch(() => null);
        if (after?.issue?.path !== path) throw error;
        outcome = 'issued';
      }

      if (outcome === 'issued') {
        record({
          actorId: who.id,
          actorRole: who.isAdmin ? 'admin' : 'client',
          category: 'compliance',
          action: 'will_issued',
          summary:
            will.status === 'held_for_review'
              ? 'Released a will that was held for an adviser, and issued it'
              : 'Issued a will',
          entityType: 'will',
          entityId: id,
          metadata: { verificationCode: code, pages, forSomeoneElse: will.userId !== who.id },
        });
        const issued = await store.get(id);
        return c.json(willView(issued ?? will, who), 201);
      }
      // Either someone else issued it first, or the code is taken. Read the
      // will again and go round: the first answers with their issue.
      await discard(path);
    }
    throw new Error('Could not issue the will: no unused verification code was found');
  });

  app.get('/wills/drafts/:id/document.pdf', async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    const id = c.req.param('id');
    if (!UUID.test(id)) return willNotFound(c);
    const will = await store.get(id);
    if (!will || !maySee(will, who)) return willNotFound(c);

    if (!will.issue) {
      return c.json(
        { error: 'This will has not been issued', code: 'WILL_NOT_ISSUED', status: will.status },
        409,
      );
    }

    const unavailable = (cause: unknown) => {
      report(cause instanceof Error ? cause : new Error(String(cause)), {
        requestId: c.get('requestId') as string | undefined,
        userId: who.id,
      });
      return c.json(
        {
          error: 'The issued will could not be read. We have been told and will put it right.',
          code: 'WILL_FILE_UNAVAILABLE',
        },
        500,
      );
    };

    let file: Uint8Array<ArrayBuffer>;
    try {
      file = new Uint8Array(await files.get(will.issue.path));
    } catch (error: unknown) {
      return unavailable(error);
    }
    // The stored file is the will that was issued, or it is not handed out.
    if ((await sha256Hex(file)) !== will.issue.sha256) {
      return unavailable(new Error('An issued will no longer matches its recorded fingerprint'));
    }

    return c.body(file, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': attachmentHeader(`last-will-${will.issue.code}.pdf`),
      'Cache-Control': 'private, no-store',
    });
  });
}
