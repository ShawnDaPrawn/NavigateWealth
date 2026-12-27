/** Draft documents, working fields and the right to issue the first invitations.
 * All records keep their existing keys. Only a short-lived dispatch claim is new. */
import * as kv from '../kv_store.tsx';
import { EsignKeys } from '../esign-keys.ts';
import type {
  EsignAuditEvent,
  EsignDocument,
  EsignEnvelope,
  EsignField,
  EsignEnvelopeDocumentRef,
} from '../esign-types.ts';
import type { PageManifest } from '../esign-pdf-transform.ts';

type EnvelopeStatus = EsignEnvelope['status'];
/** Where an envelope's life ends. Nothing moves it on from here. */
const ENDED: EnvelopeStatus[] = ['completed', 'voided', 'declined', 'expired'];

export const documents = {
  envelope(id: string): Promise<EsignEnvelope | null> {
    return kv.get(EsignKeys.envelope(id));
  },
  /**
   * Move an envelope to `status` and answer the status it had. Null, with
   * nothing changed, when it has already ended or is not in `from`.
   *
   * The check and the write are one step. A signature, a sweep or a completion
   * job that was already running when the sender recalled the document used to
   * write over the recall and set it moving again.
   */
  async move(
    id: string,
    status: EnvelopeStatus,
    fields: Partial<EsignEnvelope> = {},
    from?: EnvelopeStatus[],
  ): Promise<EnvelopeStatus | null> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const current = await documents.envelope(id);
      if (!current) throw new Error('Envelope not found');
      const was = current.status;
      const allowed = from ? from.includes(was) : was === status || !ENDED.includes(was);
      if (!allowed || current.deleted_at) return null;
      const next = { ...current, status, updated_at: new Date().toISOString(), ...fields };
      if (await kv.setIfFieldEquals(EsignKeys.envelope(id), next, 'status', was)) return was;
    }
    throw new Error('The envelope is being changed by someone else');
  },
  /**
   * Change the signing order of a draft or of a document that nobody has
   * signed yet. Answers the envelope as it was, or null when it is past that.
   */
  async setSigningMode(
    id: string,
    mode: EsignEnvelope['signing_mode'],
  ): Promise<EsignEnvelope | null> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const was = await documents.envelope(id);
      if (!was || was.deleted_at || !['draft', 'sent'].includes(was.status)) return null;
      const next = { ...was, signing_mode: mode, updated_at: new Date().toISOString() };
      const sameOrder = { signing_mode: was.signing_mode ?? null };
      if (await kv.setIfFieldEquals(EsignKeys.envelope(id), next, 'status', was.status, sameOrder))
        return was;
    }
    throw new Error('The envelope is being changed by someone else');
  },
  /**
   * Give an envelope that completed without a signed copy its copy. Nothing
   * else on the record changes. False when it has one by now.
   */
  async addSignedCopy(id: string, path: string, hash: string): Promise<boolean> {
    const current = await documents.envelope(id);
    if (!current || current.signed_document_path || current.deleted_at) return false;
    const next = { ...current, signed_document_path: path, signed_document_hash: hash };
    return kv.setIfFieldEquals(EsignKeys.envelope(id), next, 'status', 'completed');
  },
  auditEvents(id: string): Promise<EsignAuditEvent[]> {
    return kv.getByPrefixWhereFieldEquals(EsignKeys.PREFIX_AUDIT, 'envelope_id', id);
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
}

type SentFields = Required<
  Pick<EsignEnvelope, 'signing_mode' | 'sent_at' | 'expires_at' | 'consent_version'>
>;

/** Take a piece of work that only one worker may do. Null while another has it. */
async function takeClaim(key: string): Promise<Claim | null> {
  const owner = crypto.randomUUID();
  const claim: Claim = { owner, expiresAt: Date.now() + INVITE_LEASE_MS };
  if (!(await kv.setIfAbsent(key, claim))) {
    const current: Claim | null = await kv.get(key);
    if (!current || !Number.isFinite(current.expiresAt) || current.expiresAt > Date.now())
      return null;
    // A second worker can recover the same stale claim. Only one can win.
    if (!(await kv.setIfFieldEquals(key, claim, 'owner', current.owner))) return null;
  }
  return claim;
}

async function claimWork(key: string) {
  const claim = await takeClaim(key);
  return claim && { release: () => kv.delIfFieldEquals(key, 'owner', claim.owner) };
}

/** The right to make a missing signed copy, so that two people never make two. */
export const claimSignedCopy = (id: string) => claimWork(EsignKeys.signedCopyClaim(id));

/** The right to remind an envelope's signers: every server runs the reminder sweep. */
export const claimReminderSweep = (id: string) => claimWork(EsignKeys.reminderClaim(id));

export async function claimInvitation(id: string) {
  const key = EsignKeys.invitationClaim(id);
  const claim = await takeClaim(key);
  if (!claim) return null;

  let released = false;
  return {
    async markSent(fields: SentFields) {
      const draft = await documents.envelope(id);
      if (released || draft?.status !== 'draft' || Date.now() >= claim.expiresAt) return false;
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
    release() {
      released = true;
      return kv.delIfFieldEquals(key, 'owner', claim.owner);
    },
  };
}
