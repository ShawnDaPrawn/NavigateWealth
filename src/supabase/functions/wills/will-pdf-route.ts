/**
 * GET /wills/drafts/:id/preview.pdf    the drafted will as it will be printed
 *
 * The pages the client will sign, marked as a draft on every one and carrying
 * no verification code. It is made from the stored will each time it is asked
 * for and is not kept: only an issued will is a document of record.
 *
 * For the will's owner or an admin. A will held for an adviser is not shown to
 * its owner until it has been released. An issued will has no preview: its
 * document is the stored file (`issue-route.ts`), and a copy of it marked as
 * a draft would be a second, different paper.
 */
import type { Hono } from 'npm:hono';

import { caller, notSignedIn, UUID, willNotFound } from './caller.ts';
import { mayRead, maySee, type WillStore } from './store.ts';
import { renderWillPdf, UnprintableTextError } from './will-pdf.ts';

export interface WillPdfRouteOptions {
  store: WillStore;
  now?: () => number;
}

export function registerWillPdfRoutes(app: Hono, options: WillPdfRouteOptions): void {
  const { store } = options;
  const now = options.now ?? (() => Date.now());

  app.get('/wills/drafts/:id/preview.pdf', async (c) => {
    const who = caller(c);
    if (!who) return notSignedIn(c);

    const id = c.req.param('id');
    if (!UUID.test(id)) return willNotFound(c);
    const will = await store.get(id);
    if (!will || !maySee(will, who)) return willNotFound(c);

    if (!will.will) {
      return c.json(
        { error: 'This will has not been drafted', code: 'WILL_NOT_DRAFTED', status: will.status },
        409,
      );
    }
    if (will.status === 'issued') {
      return c.json({ error: 'This will has been issued', code: 'WILL_ISSUED' }, 409);
    }
    if (!mayRead(will, who)) {
      return c.json(
        { error: 'An adviser is reading this will first', code: 'WILL_HELD_FOR_REVIEW' },
        409,
      );
    }

    try {
      const pdf = await renderWillPdf(will.will, {
        testatorName: will.answers.testator.fullName,
        createdAt: new Date(now()),
      });
      // A copy with a buffer of its own, which is what a response body is typed as.
      return c.body(new Uint8Array(pdf.bytes), 200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="will-draft.pdf"',
        'Cache-Control': 'private, no-store',
      });
    } catch (error: unknown) {
      if (!(error instanceof UnprintableTextError)) throw error;
      return c.json(
        {
          error: 'This will has characters that cannot be printed yet. An adviser will finish it.',
          code: 'WILL_NOT_PRINTABLE',
          characters: error.characters,
        },
        422,
      );
    }
  });
}
