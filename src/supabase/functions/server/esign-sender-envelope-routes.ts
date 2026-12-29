/**
 * E-sign sender routes — a client's envelopes.
 *
 * WHY THIS FILE HOLDS ONE ROUTE
 * -----------------------------
 * It used to carry four more: `POST /envelopes/:id/sign`, `/reject`,
 * `/signers/:signerId/verify` and `/signers/:signerId/otp/send`. None of them
 * authenticated the caller in any way — no session, no signer token — and
 * `/sign` skipped every check the real signing flow makes (envelope state and
 * expiry, OTP / access-code / KBA factors, signing order, field ownership). A
 * caller holding an envelope id and a signer id, both of which appear in signer
 * pages and webhook payloads, could mark a signer as signed with a signature of
 * their choosing, overwrite field values, and trigger the platform-sealed
 * completion.
 *
 * Nothing in the app called them: signers sign through the token-authenticated
 * `/signer/*` routes (`esign-signer-*-routes.ts`), which enforce all of the
 * above. So they were removed rather than guarded. Do not reintroduce a
 * signing route that takes a signer id instead of the signer's access token.
 */
import { Hono } from 'npm:hono';
import { getAuthContext } from './auth-mw.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { belongsToFirm } from './esign-firm-scope.ts';
import { getClientEnvelopes } from './esign-services.ts';
import { canAccessClientAs } from './client-access.ts';
import { signInAccount } from './esign-sender.ts';
import { authErrorResponse } from './esign-auth-error-response.ts';
import { envelopeForClient, envelopeForViewer } from './esign-client-envelope-view.ts';

const log = createModuleLogger('esign-sender-envelope-routes');

const app = new Hono();

app.get('/clients/:clientId/envelopes', async (c) => {
  try {
    // Authenticate
    const ctx = await getAuthContext(c);
    const clientId = c.req.param('clientId')!;

    // The shared client-access policy: the client themself, a platform admin,
    // or the client's ASSIGNED adviser. This used to restrict only the
    // 'client' role, so every other role could list any client's envelopes.
    if (!(await canAccessClientAs({ id: ctx.userId, role: ctx.role }, clientId))) {
      return c.json({ error: 'Forbidden: You may only view your own envelopes' }, 403);
    }

    // A client is looked up by the address of their own account, whoever asks and
    // whatever the request says. It is theirs alone. The one their mail goes to can
    // be a parent's, and would list the parent's documents (client-email-identity.ts).
    const viewer = { id: ctx.userId, email: ctx.user?.email ?? null };
    const address = viewer.id === clientId ? viewer.email : (await signInAccount(clientId))?.email;
    const envelopes = await getClientEnvelopes(clientId, address || undefined);

    // They see what their own pages show (esign-client-envelope-view.ts). A client
    // is nobody's staff: the firm check below gave them an empty list, whatever had
    // been sent to them.
    if (ctx.role === 'client') {
      const sentToThem = envelopes
        .map((e) => envelopeForClient(e as unknown as Record<string, unknown>, viewer))
        .filter(Boolean);
      return c.json({ envelopes: sentToThem });
    }

    // P6.9 — a client can legitimately span firms on a multi-tenant
    // install, but staff should only ever see envelopes that belong to
    // their own firm.
    const scoped = (envelopes as unknown as Array<Record<string, unknown>>).filter((e) =>
      belongsToFirm(ctx.user, { firm_id: (e.firm_id as string | undefined) ?? null }),
    );

    return c.json({ envelopes: scoped.map((e) => envelopeForViewer(e, viewer)) });
  } catch (error: unknown) {
    log.error('❌ Get client envelopes error:', error);
    return authErrorResponse(error, 'Failed to fetch envelopes');
  }
});

export default app;
