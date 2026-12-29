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
import { isCarbonCopy, signingRefusal } from './esign-signer-guards.ts';

/** Fields a signer record must never carry to a browser. */
const SIGNER_SECRETS = ['access_token', 'access_code', 'otp_hash', 'otp_expires_at'] as const;

export interface EnvelopeViewer {
  id: string;
  email?: string | null;
}

interface Addressee {
  email?: string | null;
  client_id?: string | null;
}
interface SignerLike extends Addressee {
  [key: string]: unknown;
}

const sameAddress = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

const isOwn = (signer: Addressee, viewer: EnvelopeViewer) =>
  signer.client_id === viewer.id || sameAddress(signer.email, viewer.email);

/** Is a document about this client, kept in their file, or for them to sign? */
export const concernsClient = (
  envelope: { client_id?: string; file_client_id?: string; signers?: Addressee[] },
  viewer: EnvelopeViewer,
) =>
  envelope.client_id === viewer.id ||
  envelope.file_client_id === viewer.id ||
  !!envelope.signers?.some((signer) => isOwn(signer, viewer));

/**
 * The address to look envelopes up by: the client's own when the client asks,
 * so a client cannot name someone else's; otherwise the one the route gives.
 */
export function envelopeLookupEmail(
  viewer: EnvelopeViewer,
  clientId: string,
  otherwise?: string | null,
): string | undefined {
  if (viewer.id === clientId) return viewer.email || undefined;
  return otherwise || undefined;
}

/** For staff: the envelope with every signer's secrets removed, but the viewer's own signing token. */
export function envelopeForViewer<T extends { signers?: SignerLike[] }>(
  envelope: T,
  viewer: EnvelopeViewer,
): T {
  if (!Array.isArray(envelope.signers)) return envelope;
  return {
    ...envelope,
    signers: envelope.signers.map((signer) => {
      const out: SignerLike = { ...signer };
      for (const field of SIGNER_SECRETS) {
        if (field === 'access_token' && isOwn(signer, viewer)) continue;
        delete out[field];
      }
      return out;
    }),
  };
}

/** What a client's own pages show of a document sent to them. */
const SHOWN_TO_CLIENTS = [
  'id',
  'title',
  'message',
  'status',
  'signing_mode',
  'created_at',
  'sent_at',
  'expires_at',
  'completed_at',
  'totalSigners',
  'signedCount',
] as const;
const SHOWN_OF_SIGNERS = ['id', 'name', 'role', 'kind', 'order', 'status', 'signed_at'] as const;

const pick = (record: Record<string, unknown>, fields: readonly string[]) =>
  Object.fromEntries(fields.filter((f) => record[f] !== undefined).map((f) => [f, record[f]]));

/**
 * For a client: a document that was sent to them, or null when it was not. A
 * draft is the practice's own, and a document about them can be for somebody
 * else to sign.
 *
 * The stored record also holds every signer's answers and drawn signature,
 * their telephone number and IP address, the recipients typed on the draft with
 * their access codes, and where the files are kept. So this names what goes
 * out, and leaves out the rest.
 *
 * Their own signing token goes along when it opens something: the document
 * while it is their turn to sign, the signed copy once everyone has signed.
 */
export function envelopeForClient(
  envelope: { [key: string]: unknown; signers?: SignerLike[] },
  viewer: EnvelopeViewer,
): Record<string, unknown> | null {
  const signers = Array.isArray(envelope.signers) ? envelope.signers : [];
  if (envelope.status === 'draft' || !signers.some((s) => isOwn(s, viewer))) return null;

  const opens = (signer: SignerLike) =>
    envelope.status === 'completed' ||
    (!isCarbonCopy(signer) && !signingRefusal(envelope, signer, { turn: true }));

  return {
    ...pick(envelope, SHOWN_TO_CLIENTS),
    // Whose list this is. The document may be linked to another client.
    client_id: viewer.id,
    signers: signers.map((signer) => ({
      ...pick(signer, SHOWN_OF_SIGNERS),
      ...(isOwn(signer, viewer) && {
        ...pick(signer, ['client_id', 'email']),
        ...(opens(signer) && pick(signer, ['access_token'])),
      }),
    })),
  };
}
