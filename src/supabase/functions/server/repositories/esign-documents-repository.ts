/** Draft documents, working fields and the right to issue the first invitations.
 * All records keep their existing keys. Only a short-lived dispatch claim is new. */
import * as kv from '../kv_store.tsx';
import { EsignKeys } from '../esign-keys.ts';
import type {
  EsignDocument,
  EsignEnvelope,
  EsignField,
  ReminderReceipt,
  EsignEnvelopeDocumentRef,
} from '../esign-types.ts';
import type { PageManifest } from '../esign-pdf-transform.ts';

export const documents = {
  envelope(id: string): Promise<EsignEnvelope | null> {
    return kv.get(EsignKeys.envelope(id));
  },
  document(id: string): Promise<EsignDocument | null> {
    return kv.get(EsignKeys.PREFIX_DOCUMENT + id);
  },
  orderedList(id: string): Promise<EsignEnvelopeDocumentRef[] | null> {
    return kv.get(EsignKeys.envelopeDocuments(id));
  },
  async saveOrder(id: string, sorted: EsignEnvelopeDocumentRef[]) {
    await kv.set(EsignKeys.envelopeDocuments(id), sorted);
    const envelope = await documents.envelope(id);
    if (envelope && sorted.length > 0 && envelope.document_id !== sorted[0].document_id) {
      await kv.set(EsignKeys.envelope(id), {
        ...envelope,
        document_id: sorted[0].document_id,
        updated_at: new Date().toISOString(),
      });
    }
  },
  documentManifest(id: string, documentId: string): Promise<PageManifest | null> {
    return kv.get(EsignKeys.envelopeDocumentManifest(id, documentId));
  },
  removeDocumentManifest(id: string, documentId: string) {
    return kv.del(EsignKeys.envelopeDocumentManifest(id, documentId));
  },
  async removeFields(id: string, remaining: string[], removed: EsignField[]) {
    await kv.set(EsignKeys.envelopeFields(id), remaining);
    for (const f of removed) await kv.del(EsignKeys.field(f.id));
  },
  manifest(id: string): Promise<PageManifest | null> {
    return kv.get(EsignKeys.envelopeManifest(id));
  },
  saveManifest(id: string, manifest: PageManifest) {
    return kv.set(EsignKeys.envelopeManifest(id), manifest);
  },
  removeManifest(id: string) {
    return kv.del(EsignKeys.envelopeManifest(id));
  },
  async recordMaterialisation(id: string, path: string, pageCount: number, hash: string) {
    const original = await documents.document(id);
    if (!original) throw new Error('Source document missing');
    return kv.set(EsignKeys.PREFIX_DOCUMENT + id, {
      ...original,
      original_storage_path: original.original_storage_path ?? original.storage_path,
      original_page_count: original.original_page_count ?? original.page_count,
      storage_path: path,
      page_count: pageCount,
      hash,
      materialised_at: new Date().toISOString(),
    });
  },
  async restoreSource(document: EsignDocument, page_count: number, hash: string) {
    const {
      original_storage_path,
      original_page_count: _count,
      materialised_at: _prepared,
      ...source
    } = document;
    if (!original_storage_path) throw new Error('Missing original document');
    await kv.set(EsignKeys.PREFIX_DOCUMENT + document.id, {
      ...source,
      storage_path: original_storage_path,
      page_count,
      hash,
    });
  },
  clearDraftFields(envelopeId: string, fields: EsignField[]) {
    const keys = fields
      .filter((field) => typeof field.id === 'string' && field.id.length > 0)
      .map((field) => EsignKeys.field(field.id));
    return kv.mdel([EsignKeys.envelopeFields(envelopeId), ...keys]);
  },
  saveField(field: EsignField) {
    return kv.set(EsignKeys.field(field.id), field);
  },
};

// Same horizon as the completion queue, longer than an Edge worker can run.
// An interrupted request must not leave a draft permanently locked.
export const INVITE_LEASE_MS = 7 * 60 * 1000;
interface Claim {
  owner: string;
  expiresAt: number;
  pending?: ReminderReceipt;
}

type SentFields = Required<
  Pick<EsignEnvelope, 'signing_mode' | 'sent_at' | 'expires_at' | 'consent_version'>
>;

// Claim before reading the audit history. Overlapping sweeps must not both
// decide that a tier is due from the same snapshot.
export function claimReminderSweep(id: string) {
  return claimDispatch(EsignKeys.reminderClaim(id));
}

async function claimDispatch(key: string) {
  const owner = crypto.randomUUID();
  const claim: Claim = { owner, expiresAt: Date.now() + INVITE_LEASE_MS };
  if (!(await kv.setIfAbsent(key, claim))) {
    const current: Claim | null = await kv.get(key);
    if (!current || !Number.isFinite(current.expiresAt) || current.expiresAt > Date.now())
      return null;
    if (current.pending) claim.pending = current.pending;
    // A second worker can recover the same stale claim. Only one can win.
    if (!(await kv.setIfFieldEquals(key, claim, 'owner', current.owner))) return null;
  }

  let released = false;
  return {
    claim,
    active: () => !released && Date.now() < claim.expiresAt,
    release() {
      released = true;
      // Recover the missing audit on the next tick without sending the mail again.
      if (claim.pending) {
        return kv.setIfFieldEquals(key, { ...claim, expiresAt: 0 }, 'owner', owner);
      }
      return kv.delIfFieldEquals(key, 'owner', owner);
    },
  };
}

export async function claimInvitation(id: string) {
  const lease = await claimDispatch(EsignKeys.invitationClaim(id));
  if (!lease) return null;
  return {
    release: lease.release,
    async markSent(fields: SentFields) {
      const draft = await documents.envelope(id);
      if (!lease.active() || draft?.status !== 'draft') return false;
      // Commit one draft transition before delivering anything.
      return kv.setIfFieldEquals(
        EsignKeys.envelope(id),
        {
          ...draft,
          ...fields,
          status: 'sent',
          updated_at: new Date().toISOString(),
        },
        'status',
        'draft',
      );
    },
  };
}
