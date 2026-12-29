/**
 * Evidence documents kept against one requirement on a person's compliance
 * record: the ID copy, the proof of address, the source of funds letter.
 *
 * Files go to a private Supabase Storage bucket the way staff documents do
 * (`personnel-documents-service.ts`): never public, one folder per person and
 * requirement, opened through a short-lived signed link. The person's record
 * keeps each document's entry with its storage path. A path is only ever read
 * from that record, never from a request.
 */

import {
  REPORT_PROVEN_REQUIREMENTS,
  type EvidenceDocument,
  type RequirementState,
  type SubjectRecord,
} from '../../../shared/compliance/riskReport.ts';
import { saToday } from '../../../shared/compliance/calendar.ts';
import type { SubjectKind } from '../../../shared/compliance/rmcp.ts';
import { createServiceClient } from './client-management-utils.ts';
import { requireLiveConfig, type Actor } from './compliance-config-service.ts';
import { getSubject } from './compliance-reports-service.ts';
import { APIError, NotFoundError } from './error.middleware.ts';
import { subjectRecords } from './repositories/compliance-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('compliance-evidence');

export const COMPLIANCE_EVIDENCE_BUCKET = 'make-91ed8379-compliance-evidence';
export const MAX_EVIDENCE_BYTES = 6 * 1024 * 1024;
export const ALLOWED_EVIDENCE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
/** How many documents one requirement can hold. */
export const MAX_EVIDENCE_PER_REQUIREMENT = 20;
/** How long an opened document's link works. */
const SIGNED_URL_SECONDS = 10 * 60;

/** Ids become folder names, so only what a generated id can contain is let through. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

export function safeEvidenceFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9.-]/g, '_').slice(-120);
  return cleaned.replace(/^\.+/, '') || 'document';
}

/** The name shown to people: what the file was called, without control characters. */
function displayName(name: string): string {
  const cleaned = [...name]
    .filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
    .join('')
    .trim();
  return cleaned.slice(0, 160) || 'Document';
}

/** The evidence text written when attaching a document marks a requirement done. */
export const attachedEvidenceText = (name: string) => `Document on file: ${name}`;

function assertIds(subjectId: string, requirementId: string): void {
  if (!SAFE_ID.test(subjectId) || !SAFE_ID.test(requirementId)) {
    throw new NotFoundError('Requirement not found');
  }
}

async function ensureBucket(supabase: ReturnType<typeof createServiceClient>): Promise<void> {
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (buckets?.some((b: { name: string }) => b.name === COMPLIANCE_EVIDENCE_BUCKET)) return;
  const { error } = await supabase.storage.createBucket(COMPLIANCE_EVIDENCE_BUCKET, {
    public: false,
    fileSizeLimit: MAX_EVIDENCE_BYTES,
    allowedMimeTypes: ALLOWED_EVIDENCE_TYPES,
  });
  // Two first uploads arriving together both try to create it: the loser is fine.
  if (error && !/already exists|duplicate/i.test(error.message ?? '')) {
    log.error('Evidence bucket could not be created', listError ?? error);
    throw new APIError(
      'The document store could not be set up, so nothing was saved. Try again, and tell the system administrator if it keeps happening.',
      500,
      'EVIDENCE_STORE_UNAVAILABLE',
    );
  }
}

export interface EvidenceUpload {
  subjectId: string;
  subjectKind: SubjectKind;
  requirementId: string;
  file: File;
  /** False keeps a "to do" requirement as it is. */
  markDone: boolean;
}

export async function uploadEvidence(
  input: EvidenceUpload,
  actor: Actor,
  now: Date = new Date(),
): Promise<{ record: SubjectRecord; document: EvidenceDocument }> {
  const { subjectId, subjectKind, requirementId, file } = input;
  assertIds(subjectId, requirementId);
  if (!ALLOWED_EVIDENCE_TYPES.includes(file.type)) {
    throw new APIError('Choose a PDF, JPG or PNG file.', 400, 'EVIDENCE_TYPE');
  }
  if (file.size > MAX_EVIDENCE_BYTES) {
    throw new APIError('The file is larger than 6 MB.', 413, 'EVIDENCE_TOO_LARGE');
  }
  if (file.size === 0) throw new APIError('The file is empty.', 400, 'EVIDENCE_EMPTY');

  const config = await requireLiveConfig();
  if (!config.frameworks[subjectKind].requirements.some((r) => r.id === requirementId)) {
    throw new NotFoundError('Requirement not found');
  }
  const before = await getSubject(subjectId, subjectKind);
  if (
    (before.requirements[requirementId]?.documents?.length ?? 0) >= MAX_EVIDENCE_PER_REQUIREMENT
  ) {
    throw new APIError(
      `A requirement can hold ${MAX_EVIDENCE_PER_REQUIREMENT} documents. Remove one first.`,
      409,
      'EVIDENCE_FULL',
    );
  }

  const supabase = createServiceClient();
  await ensureBucket(supabase);

  const id = crypto.randomUUID();
  const path = `${subjectId}/${requirementId}/${id}-${safeEvidenceFileName(file.name || '')}`;
  const { error } = await supabase.storage
    .from(COMPLIANCE_EVIDENCE_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) {
    log.error('Evidence upload failed', error);
    throw new APIError('The file could not be stored. Try again.', 500, 'EVIDENCE_UPLOAD_FAILED');
  }

  const document: EvidenceDocument = {
    id,
    name: displayName(file.name || ''),
    contentType: file.type,
    size: file.size,
    path,
    uploadedBy: actor.name,
    uploadedAt: now.toISOString(),
  };

  // Read again: the upload took a moment and the record may have moved.
  const record = await getSubject(subjectId, subjectKind);
  const current: RequirementState = record.requirements[requirementId] ?? {
    status: 'todo',
    evidence: '',
    recordedBy: '',
    recordedAt: '',
  };
  // What a risk report proves is never marked done by hand, or by a file.
  const completes =
    input.markDone && current.status === 'todo' && !REPORT_PROVEN_REQUIREMENTS.has(requirementId);
  const state: RequirementState = {
    ...(completes
      ? {
          status: 'done',
          evidence: attachedEvidenceText(document.name),
          recordedBy: actor.name,
          recordedAt: saToday(now),
        }
      : current),
    documents: [...(current.documents ?? []), document],
  };
  const next: SubjectRecord = {
    ...record,
    subjectKind,
    requirements: { ...record.requirements, [requirementId]: state },
    updatedAt: now.toISOString(),
  };
  await subjectRecords.put(subjectId, next);
  return { record: next, document };
}

/**
 * The document with this id on this person's requirement. Anything else, a
 * document of another person or another requirement included, is not found.
 */
async function findDocument(
  subjectId: string,
  requirementId: string,
  documentId: string,
): Promise<{ record: SubjectRecord; state: RequirementState; document: EvidenceDocument }> {
  assertIds(subjectId, requirementId);
  const record = await subjectRecords.get(subjectId);
  const state = record?.requirements[requirementId];
  const document = state?.documents?.find((d) => d.id === documentId);
  // The stored path must sit in this person's folder for this requirement.
  if (
    !record ||
    !state ||
    !document ||
    !document.path.startsWith(`${subjectId}/${requirementId}/`)
  ) {
    throw new NotFoundError('Document not found');
  }
  return { record, state, document };
}

/** A short-lived link to one stored document. */
export async function evidenceUrl(
  subjectId: string,
  requirementId: string,
  documentId: string,
): Promise<string> {
  const { document } = await findDocument(subjectId, requirementId, documentId);
  const { data, error } = await createServiceClient()
    .storage.from(COMPLIANCE_EVIDENCE_BUCKET)
    .createSignedUrl(document.path, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) {
    log.error('Evidence signed URL failed', error);
    throw new APIError('The document could not be opened. Try again.', 500, 'EVIDENCE_OPEN_FAILED');
  }
  return data.signedUrl;
}

/** Delete the stored file, then its entry on the record. */
export async function removeEvidence(
  subjectId: string,
  requirementId: string,
  documentId: string,
  now: Date = new Date(),
): Promise<{ record: SubjectRecord; document: EvidenceDocument }> {
  const { document } = await findDocument(subjectId, requirementId, documentId);
  const { error } = await createServiceClient()
    .storage.from(COMPLIANCE_EVIDENCE_BUCKET)
    .remove([document.path]);
  if (error) {
    log.error('Evidence removal failed', error);
    throw new APIError(
      'The file could not be removed, so it is still on the record. Try again.',
      500,
      'EVIDENCE_REMOVE_FAILED',
    );
  }
  // Read again: that took a moment, and the record may have moved.
  const { record, state } = await findDocument(subjectId, requirementId, documentId);
  const documents = (state.documents ?? []).filter((d) => d.id !== documentId);
  // A requirement that was done only because this file was attached is open again.
  const reopened =
    documents.length === 0 &&
    state.status === 'done' &&
    // Done because a file was attached, whichever file that was: once the last
    // one goes, nothing supports it any more.
    state.evidence.startsWith(attachedEvidenceText(''));
  const nextState: RequirementState = {
    ...(reopened ? { status: 'todo', evidence: '', recordedBy: '', recordedAt: '' } : state),
    documents: documents.length ? documents : undefined,
  };
  const next: SubjectRecord = {
    ...record,
    requirements: { ...record.requirements, [requirementId]: nextState },
    updatedAt: now.toISOString(),
  };
  await subjectRecords.put(subjectId, next);
  return { record: next, document };
}
