/**
 * What `GET /clients/:clientId/envelopes` shows its caller.
 *
 * Envelopes are found by client id and by signer address. The address used to
 * come from the `email` query whoever asked, and every signer went out whole,
 * so a signed-in client could name anyone's address and read their envelopes
 * with each signer's signing token, access code and OTP hash: enough to sign
 * as them. Now a client is looked up by their own account address only, and
 * no signer's secrets leave the server except the viewer's own signing token,
 * which the portal links to `/sign` with (it is the token their email holds).
 */

/** Fields a signer record must never carry to a browser. */
const SIGNER_SECRETS = ['access_token', 'access_code', 'otp_hash', 'otp_expires_at'] as const;

export interface EnvelopeViewer {
  id: string;
  email?: string | null;
}

interface SignerLike {
  email?: string | null;
  client_id?: string | null;
  [key: string]: unknown;
}

const sameAddress = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The address to look envelopes up by: the client's own when the client asks,
 * so a client cannot name someone else's; otherwise the one the query gives.
 */
export function envelopeLookupEmail(
  viewer: EnvelopeViewer,
  clientId: string,
  queryEmail?: string | null,
): string | undefined {
  if (viewer.id === clientId) return viewer.email || undefined;
  return queryEmail || undefined;
}

/** The envelope with every signer's secrets removed, but the viewer's own signing token. */
export function envelopeForViewer<T extends { signers?: SignerLike[] }>(
  envelope: T,
  viewer: EnvelopeViewer,
): T {
  if (!Array.isArray(envelope.signers)) return envelope;
  return {
    ...envelope,
    signers: envelope.signers.map((signer) => {
      const own = signer.client_id === viewer.id || sameAddress(signer.email, viewer.email);
      const out: SignerLike = { ...signer };
      for (const field of SIGNER_SECRETS) {
        if (field === 'access_token' && own) continue;
        delete out[field];
      }
      return out;
    }),
  };
}
