/**
 * A signing link whose signer has finished.
 *
 * Submitting retires the link (`rotateSignerToken`), so nobody can sign with it
 * again or open the document through it. The signer who opened it once more,
 * usually to find their copy, was then told that the link had expired and to
 * ask for a new one.
 *
 * What is kept under the old token says who finished with it. That is enough to
 * answer "you have already signed" and opens nothing.
 */
import { createKvRepository } from './repositories/kv-repository.ts';
import { getEnvelopeDetails } from './esign-services.ts';
import type { EsignEnvelopeDetails, EsignSigner } from './esign-types.ts';

const PREFIX = 'esign:token-used:';
const usedLinks = createKvRepository<{ signer_id: string; envelope_id: string }>(PREFIX);

/** A signature stands in these: nobody has recalled, declined or let the document lapse since. */
const STANDING = new Set<string>(['sent', 'partially_signed', 'completing', 'completed']);

export function rememberUsedLink(
  token: string,
  signer: Pick<EsignSigner, 'id' | 'envelope_id'>,
): Promise<void> {
  return usedLinks.put(token, { signer_id: signer.id, envelope_id: signer.envelope_id });
}

/** What the signing page shows somebody who has already signed, or null when they have not. */
export function alreadySigned(envelope: EsignEnvelopeDetails, signer: EsignSigner) {
  const deleted = (envelope as { deleted_at?: string }).deleted_at;
  if (signer.status !== 'signed' || deleted || !STANDING.has(envelope.status)) return null;
  return {
    signer_status: signer.status,
    envelope_title: envelope.title,
    envelope_status: envelope.status,
    signer_language: (signer as { language?: string }).language || 'en',
  };
}

export async function alreadySignedThrough(token: string) {
  const link = await usedLinks.get(token);
  const envelope = link ? await getEnvelopeDetails(link.envelope_id) : null;
  const signer = envelope?.signers?.find((s) => s.id === link?.signer_id);
  return envelope && signer ? alreadySigned(envelope, signer) : null;
}

/** A document that is deleted for good takes its used links with it. */
export async function forgetUsedLinks(envelopeId: string): Promise<void> {
  const rows = await usedLinks.listWithKeys('used signing links of a document deleted for good');
  await usedLinks.removeMany(
    rows
      .filter(({ value }) => value?.envelope_id === envelopeId)
      .map(({ key }) => key.slice(PREFIX.length)),
  );
}
