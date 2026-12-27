/**
 * The documents waiting for this client's own signature, and where they sign.
 *
 * An envelope still open can be waiting on someone else (a spouse on a joint
 * record of advice) after the client has signed, so this reads the client's
 * own signer record, not the envelope's status alone. The envelopes endpoint
 * marks that record: it returns the client's own signing token and no one
 * else's, and only while it is their turn (`esign-client-envelope-view.ts`).
 * That token opens `/sign`.
 */
import { formatDay } from './homePlan';
import type { WaitingItem } from './WaitingCard';

const ENVELOPE_OPEN = new Set(['sent', 'viewed', 'partially_signed']);
const SIGNER_DONE = new Set(['signed', 'rejected', 'declined']);

interface SignerLike {
  kind?: string;
  status?: string;
  access_token?: string;
}

export interface EnvelopeLike {
  id: string;
  title: string;
  status: string;
  created_at?: string;
  sent_at?: string;
  signers?: SignerLike[];
}

/** Each document waiting for the client's signature, as the portal's lists show it. */
export function signaturesWaiting(envelopes: readonly EnvelopeLike[]): WaitingItem[] {
  return envelopes.flatMap((envelope) => {
    if (!ENVELOPE_OPEN.has(envelope.status)) return [];
    const own = (envelope.signers ?? []).find(
      (s) => s.access_token && s.kind !== 'cc' && !SIGNER_DONE.has(s.status ?? ''),
    );
    if (!own?.access_token) return [];
    const sentAt = envelope.sent_at ?? envelope.created_at;
    return [
      {
        id: `sign-${envelope.id}`,
        kind: 'Sign' as const,
        title: envelope.title,
        detail: sentAt ? `Sent ${formatDay(sentAt)}` : undefined,
        action: 'Review and sign',
        href: `/sign?token=${encodeURIComponent(own.access_token)}`,
      },
    ];
  });
}

/** The client's own key to the signed copy, once everyone has signed. */
export function signedCopyToken(envelope: EnvelopeLike): string | undefined {
  if (envelope.status !== 'completed') return undefined;
  return (envelope.signers ?? []).find((s) => s.access_token)?.access_token;
}
