/** E-sign maintenance reads must distinguish absent data from unavailable data. */
import * as kv from '../kv_store.tsx';
import { EsignKeys as keys } from '../esign-keys.ts';
import type { EsignAuditEvent, EsignEnvelope, EsignSigner } from '../esign-types.ts';

export async function readHistory(
  id: string,
  requireComplete: boolean,
): Promise<EsignAuditEvent[]> {
  const index = await kv.get(keys.envelopeAudit(id));
  if (index == null) return [];
  if (!Array.isArray(index)) throw new Error('Invalid envelope history');
  const events: (EsignAuditEvent | null)[] = await Promise.all(
    index.map((key) => kv.get(keys.PREFIX_AUDIT + key)),
  );
  if (requireComplete && events.some((event) => !event))
    throw new Error('Incomplete envelope history');
  return events
    .filter((event): event is EsignAuditEvent => !!event)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

interface StoredFile {
  envelope_id?: string;
  storage_path?: string;
  path?: string;
}

export async function recordLegacyDecline(envelope: EsignEnvelope, declinedAt: string) {
  if (!envelope.updated_at || envelope.declined_at || envelope.status !== 'declined') return false;
  return kv.setIfFieldEquals(
    keys.envelope(envelope.id),
    { ...envelope, declined_at: declinedAt, updated_at: new Date().toISOString() },
    'updated_at',
    envelope.updated_at,
  );
}

export async function retentionFiles(envelope: EsignEnvelope) {
  const id = envelope.id;
  const [certificate, attachments]: [StoredFile | null, StoredFile[] | null] = await Promise.all([
    kv.get(keys.certificate(id)),
    kv.get(keys.envelopeAttachments(id)),
  ]);
  const readPath = (file: StoredFile) => {
    const path = file.storage_path || file.path;
    if (!path || (file.envelope_id && file.envelope_id !== id)) {
      throw new Error('Incomplete or mismatched file reference');
    }
    return path;
  };
  return {
    signed: envelope.signed_document_path,
    certificate: certificate ? readPath(certificate) : undefined,
    attachments: (attachments ?? []).map(readPath),
  };
}

// Remove children before their index, so a failed step is still discoverable
// on retry. Keep requests bounded for long histories.
async function removeChildren(index: string, keyFor: (id: string) => string) {
  const ids: unknown = await kv.get(index);
  if (Array.isArray(ids)) {
    const children = ids.filter((id): id is string => typeof id === 'string').map(keyFor);
    for (let i = 0; i < children.length; i += 50) await kv.mdel(children.slice(i, i + 50));
  }
  await kv.del(index);
}

export async function removeEnvelopeRecords(envelope: EsignEnvelope) {
  const id = envelope.id;
  const signerIndex = keys.envelopeSigners(id);
  const signers = await kv.get(signerIndex);
  if (Array.isArray(signers)) {
    for (const signerId of signers) {
      if (typeof signerId !== 'string') continue;
      const key = keys.PREFIX_SIGNER + signerId;
      const signer: EsignSigner | null = await kv.get(key);
      if (signer?.access_token) await kv.del(keys.signerToken(signer.access_token));
      await kv.del(key);
    }
  }
  await kv.del(signerIndex);
  await removeChildren(keys.envelopeFields(id), keys.field);
  await removeChildren(keys.envelopeAudit(id), (key) => keys.PREFIX_AUDIT + key);
  await kv.del(keys.envelopeManifest(id));
  await kv.del(keys.envelopeAttachments(id));
  if (envelope.client_id) {
    const key = keys.clientEnvelopes(envelope.client_id);
    const list = await kv.get(key);
    if (Array.isArray(list) && list.includes(id)) {
      await kv.set(
        key,
        list.filter((entry) => entry !== id),
      );
    }
  }
  await kv.del(keys.envelope(id));
  if (await kv.get(keys.envelope(id))) throw new Error('Envelope removal not confirmed');
}

export function removeCertificateRecord(id: string) {
  return kv.del(keys.certificate(id));
}
