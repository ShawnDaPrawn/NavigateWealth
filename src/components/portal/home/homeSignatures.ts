/**
 * The envelopes waiting for this client's own signature, and where they sign.
 *
 * An envelope still open can be waiting on someone else (a spouse on a joint
 * record of advice) after the client has signed, so this reads the client's
 * own signer record, matched by client id or address, not the envelope's
 * status alone. The client signs on `/sign` with their own signing token,
 * which the envelopes endpoint returns to them and to no one else
 * (`esign-client-envelope-view.ts`). The e-signature history page is
 * read-only, so it is only the fallback when no token came back.
 */

const ENVELOPE_OPEN = new Set(['sent', 'viewed', 'partially_signed']);
const SIGNER_DONE = new Set(['signed', 'rejected', 'declined']);

interface SignerLike {
  email?: string | null;
  client_id?: string | null;
  status?: string;
  access_token?: string;
  invite_sent_at?: string | null;
}

export interface EnvelopeLike {
  id: string;
  title: string;
  status: string;
  created_at?: string;
  sent_at?: string | null;
  signers?: SignerLike[];
}

export interface SignatureWaiting {
  id: string;
  title: string;
  sentAt?: string;
  href: string;
}

const sameAddress = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export function signaturesWaiting(
  envelopes: readonly EnvelopeLike[],
  viewer: { clientId: string; email?: string },
): SignatureWaiting[] {
  return envelopes.flatMap((envelope) => {
    if (!ENVELOPE_OPEN.has(envelope.status)) return [];
    const own = (envelope.signers ?? []).find(
      (s) => s.client_id === viewer.clientId || sameAddress(s.email, viewer.email),
    );
    if (!own || SIGNER_DONE.has(own.status ?? '')) return [];
    return [
      {
        id: envelope.id,
        title: envelope.title,
        sentAt: own.invite_sent_at || envelope.sent_at || undefined,
        href: own.access_token
          ? `/sign?token=${encodeURIComponent(own.access_token)}`
          : '/e-signatures',
      },
    ];
  });
}
