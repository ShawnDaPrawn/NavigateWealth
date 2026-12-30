/**
 * E-Signature Template Service
 * CRUD operations for reusable envelope templates stored in KV.
 * Templates capture recipient configurations, source documents, field layouts,
 * signing mode, and message — enabling rapid envelope creation from saved
 * patterns without re-uploading a PDF every time.
 */

import * as kv from './kv_store.tsx';
import { EsignKeys } from './esign-keys.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { APIError } from './error.middleware.ts';
import { getEnvelopeDocuments } from './esign-documents.ts';
import {
  applyManifest,
  moveFields,
  type ApplyManifestResult,
  type PageManifest,
} from './esign-pdf-transform.ts';
import {
  calculateHash,
  downloadDocument,
  extractPageCount,
  uploadDocument,
} from './esign-storage.ts';
import { createDocument } from './esign-services.ts';
import type {
  EsignDocument,
  EsignEnvelope,
  EsignEnvelopeDocumentRef,
  EsignField,
  EsignSigner,
} from './esign-types.ts';

const log = createModuleLogger('esign-template-service');

// ============================================================================
// TYPES
// ============================================================================

export interface TemplateRecipient {
  name: string;
  email: string;
  role?: string;
  order: number;
  otpRequired: boolean;
  accessCode?: string;
  kind?: 'signer' | 'witness' | 'cc';
}

/**
 * A template describes recipient SLOTS ("Client", "Spouse", "Witness"), not
 * people. Recipients were saved with the email and access code of whoever
 * the source envelope went to, and every envelope made from the template
 * started pre-filled with them, so an express send (or a v1 API call that
 * omitted an email) could go to the previous client. The email and access
 * code are never stored. `name` stays: on a template it is the slot's label
 * ("Client"); the path that snapshots a real envelope replaces it with the
 * recipient's role before it gets here (normaliseTemplateRecipients).
 */
export function toRecipientSlots(recipients: TemplateRecipient[] | undefined): TemplateRecipient[] {
  return (recipients ?? []).map((r, index) => ({
    name: r.name?.trim() || '',
    email: '',
    role: r.role?.trim() || '',
    order: r.order ?? index + 1,
    otpRequired: r.otpRequired ?? false,
    ...(r.kind ? { kind: r.kind } : {}),
  }));
}

export interface TemplateDocument {
  documentId: string;
  order: number;
  displayName: string;
  originalFilename: string;
  pageCount: number;
  storagePath: string;
}

export interface TemplateField {
  type: EsignField['type'];
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  required: boolean;
  /** Index into the recipients array (not a specific signer ID) */
  recipientIndex: number;
  /** Template-owned source document this field belongs to. */
  documentId?: string;
  metadata?: Record<string, unknown>;
  /**
   * The field's id in the envelope the template was saved from. Other
   * fields' conditional rules and formulas refer to it; applying the
   * template rewrites those references to the new fields' ids.
   */
  key?: string;
}

export interface EsignTemplateRecord {
  id: string;
  name: string;
  description?: string;
  category?: string;
  signingMode: 'sequential' | 'parallel';
  defaultMessage?: string;
  defaultExpiryDays: number;
  recipients: TemplateRecipient[];
  documents: TemplateDocument[];
  fields: TemplateField[];
  /** Number of times this template has been used to create envelopes */
  usageCount: number;
  /**
   * Monotonically increasing template version. Starts at 1 on create.
   * Every substantive update snapshots the outgoing record into history
   * and bumps this number. Envelopes pin their `template_version` so the
   * exact snapshot stays retrievable even after later edits.
   */
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// CREATE
// ============================================================================

export async function createTemplate(params: {
  name: string;
  description?: string;
  category?: string;
  signingMode?: 'sequential' | 'parallel';
  defaultMessage?: string;
  defaultExpiryDays?: number;
  recipients?: TemplateRecipient[];
  documents?: TemplateDocument[];
  fields?: TemplateField[];
  createdBy: string;
}): Promise<EsignTemplateRecord> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const template: EsignTemplateRecord = {
    id,
    name: params.name.trim(),
    description: params.description?.trim(),
    category: params.category?.trim(),
    signingMode: params.signingMode || 'sequential',
    defaultMessage: params.defaultMessage?.trim(),
    defaultExpiryDays: params.defaultExpiryDays || 30,
    recipients: toRecipientSlots(params.recipients),
    documents: params.documents || [],
    fields: params.fields || [],
    usageCount: 0,
    version: 1,
    createdBy: params.createdBy,
    createdAt: now,
    updatedAt: now,
  };

  await kv.set(EsignKeys.template(id), template);

  const listKey = EsignKeys.templatesList();
  const templateIds: string[] = (await kv.get(listKey)) || [];
  templateIds.push(id);
  await kv.set(listKey, templateIds);

  log.success(`Template created: "${template.name}" (${id})`);
  return template;
}

// ============================================================================
// READ
// ============================================================================

/** Null: there is no such template. A read that fails throws, as in the other reads here. */
export async function getTemplate(templateId: string): Promise<EsignTemplateRecord | null> {
  const template = await kv.get(EsignKeys.template(templateId));
  if (!template) return null;

  const record = template as EsignTemplateRecord;
  if (typeof record.version !== 'number') record.version = 1;
  if (!Array.isArray(record.documents)) record.documents = [];
  if (!Array.isArray(record.recipients)) record.recipients = [];
  if (!Array.isArray(record.fields)) record.fields = [];
  return record;
}

export async function listTemplates(): Promise<EsignTemplateRecord[]> {
  const templateIds: string[] = (await kv.get(EsignKeys.templatesList())) || [];
  const templates = await Promise.all(templateIds.map((id: string) => getTemplate(id)));
  return templates
    .filter((template): template is EsignTemplateRecord => Boolean(template))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// ============================================================================
// UPDATE
// ============================================================================

const VERSIONED_KEYS = [
  'signingMode',
  'recipients',
  'documents',
  'fields',
  'defaultExpiryDays',
] as const;

function shouldBumpVersion(prev: EsignTemplateRecord, next: Partial<EsignTemplateRecord>): boolean {
  for (const key of VERSIONED_KEYS) {
    if (next[key] === undefined) continue;
    if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) return true;
  }
  return false;
}

export async function updateTemplate(
  templateId: string,
  updates: Partial<
    Omit<EsignTemplateRecord, 'id' | 'createdAt' | 'createdBy' | 'usageCount' | 'version'>
  >,
): Promise<EsignTemplateRecord | null> {
  const existing = await getTemplate(templateId);
  if (!existing) {
    log.warn(`Template not found for update: ${templateId}`);
    return null;
  }

  if (updates.recipients !== undefined) {
    updates = { ...updates, recipients: toRecipientSlots(updates.recipients) };
  }
  const bump = shouldBumpVersion(existing, updates as Partial<EsignTemplateRecord>);
  if (bump) {
    try {
      await kv.set(EsignKeys.templateVersion(templateId, existing.version ?? 1), existing);
      const idxKey = EsignKeys.templateVersionsIndex(templateId);
      const idx = ((await kv.get(idxKey)) as number[] | null) ?? [];
      const priorVersion = existing.version ?? 1;
      if (!idx.includes(priorVersion)) idx.push(priorVersion);
      await kv.set(idxKey, idx);
    } catch (err) {
      log.warn(`Failed to snapshot template ${templateId} v${existing.version}:`, {
        error: String(err),
      });
    }
  }

  const updated: EsignTemplateRecord = {
    ...existing,
    ...updates,
    id: existing.id,
    createdAt: existing.createdAt,
    createdBy: existing.createdBy,
    usageCount: existing.usageCount,
    version: bump ? (existing.version ?? 1) + 1 : (existing.version ?? 1),
    updatedAt: new Date().toISOString(),
  };

  await kv.set(EsignKeys.template(templateId), updated);
  log.success(
    `Template updated: "${updated.name}" (${templateId}) v${existing.version ?? 1}${bump ? ` -> v${updated.version}` : ' (no version bump)'}`,
  );
  return updated;
}

export async function getTemplateVersion(
  templateId: string,
  version: number,
): Promise<EsignTemplateRecord | null> {
  const live = await getTemplate(templateId);
  if (live && (live.version ?? 1) === version) return live;
  const snap = await kv.get(EsignKeys.templateVersion(templateId, version));
  return (snap as EsignTemplateRecord | null) ?? null;
}

export async function listTemplateVersions(
  templateId: string,
): Promise<{ version: number; isLive: boolean; record: EsignTemplateRecord | null }[]> {
  const live = await getTemplate(templateId);
  const idxKey = EsignKeys.templateVersionsIndex(templateId);
  const idx = ((await kv.get(idxKey)) as number[] | null) ?? [];
  const versions = new Set<number>(idx);
  if (live) versions.add(live.version ?? 1);
  const ordered = Array.from(versions).sort((a, b) => a - b);
  return Promise.all(
    ordered.map(async (v) => ({
      version: v,
      isLive: !!live && (live.version ?? 1) === v,
      record: await getTemplateVersion(templateId, v),
    })),
  );
}

/** Counts one use. The envelope stands by then, so a count that fails stops nothing. */
export async function incrementUsageCount(templateId: string): Promise<void> {
  try {
    const existing = await getTemplate(templateId);
    if (!existing) return;

    existing.usageCount = (existing.usageCount || 0) + 1;
    existing.updatedAt = new Date().toISOString();
    await kv.set(EsignKeys.template(templateId), existing);
  } catch (error) {
    log.error(`A use of template ${templateId} was not counted:`, error);
  }
}

// ============================================================================
// DELETE
// ============================================================================

export async function deleteTemplate(templateId: string): Promise<boolean> {
  const existing = await getTemplate(templateId);
  if (!existing) return false;

  await kv.del(EsignKeys.template(templateId));

  const listKey = EsignKeys.templatesList();
  const templateIds: string[] = (await kv.get(listKey)) || [];
  await kv.set(
    listKey,
    templateIds.filter((id: string) => id !== templateId),
  );

  log.success(`Template deleted: "${existing.name}" (${templateId})`);
  return true;
}

// ============================================================================
// ENVELOPE -> TEMPLATE SNAPSHOT HELPERS
// ============================================================================

async function loadEnvelopeFields(envelopeId: string): Promise<EsignField[]> {
  const rawFieldList = (await kv.get(EsignKeys.envelopeFields(envelopeId))) || [];
  if (!Array.isArray(rawFieldList)) return [];

  const fieldIds = rawFieldList.filter((item: unknown) => typeof item === 'string') as string[];
  const legacyFields = rawFieldList.filter(
    (item: unknown) => typeof item === 'object' && item !== null && (item as EsignField).id,
  ) as EsignField[];
  const fetched = await Promise.all(fieldIds.map((id: string) => kv.get(EsignKeys.field(id))));
  return [...fetched.filter(Boolean), ...legacyFields] as EsignField[];
}

function deriveTemplateExpiryDays(envelope: EsignEnvelope): number {
  const createdAt = envelope.created_at ? new Date(envelope.created_at).getTime() : Number.NaN;
  const expiresAt = envelope.expires_at ? new Date(envelope.expires_at).getTime() : Number.NaN;
  if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt) || expiresAt <= createdAt) {
    return 30;
  }
  const diffDays = Math.round((expiresAt - createdAt) / (24 * 60 * 60 * 1000));
  return Math.max(1, diffDays || 30);
}

function normaliseTemplateRecipients(
  signers: EsignSigner[],
  draftSigners: Array<{
    recipientKey?: string;
    name?: string;
    email?: string;
    role?: string;
    order?: number;
    otpRequired?: boolean;
    accessCode?: string;
    kind?: 'signer' | 'witness' | 'cc';
  }>,
): {
  recipients: TemplateRecipient[];
  recipientKeyToIndex: Map<string, number>;
} {
  const recipientKeyToIndex = new Map<string, number>();

  if (signers.length > 0) {
    const ordered = [...signers].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const recipients = ordered.map((signer, index) => {
      recipientKeyToIndex.set(signer.id, index);
      recipientKeyToIndex.set(signer.email, index);
      // A real envelope's recipients are people: the template keeps the
      // slot (labelled by role), never the person (see toRecipientSlots).
      return {
        name: signer.role || '',
        email: '',
        role: signer.role || '',
        order: signer.order ?? index + 1,
        otpRequired: signer.requires_otp ?? false,
        kind: signer.kind,
      };
    });
    return { recipients, recipientKeyToIndex };
  }

  const orderedDrafts = [...draftSigners].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const recipients = orderedDrafts.map((signer, index) => {
    const email = signer.email?.trim() || '';
    // Fields point at a recipient KEY now (recipientIdentity.ts); older ones
    // at an email. Index both, key first, or every keyed field would fall to
    // recipient 1 when the draft is saved as a template.
    if (email && !recipientKeyToIndex.has(email)) recipientKeyToIndex.set(email, index);
    if (signer.recipientKey) recipientKeyToIndex.set(signer.recipientKey, index);
    return {
      name: signer.role?.trim() || '',
      email: '',
      role: signer.role?.trim() || '',
      order: signer.order ?? index + 1,
      otpRequired: signer.otpRequired ?? false,
      kind: signer.kind,
    };
  });
  return { recipients, recipientKeyToIndex };
}

async function cloneEnvelopeDocumentsToTemplate(params: {
  envelopeId: string;
  envelope: EsignEnvelope;
  firmId: string;
}): Promise<{
  documents: TemplateDocument[];
  documentIdMap: Map<string, string>;
  /** Source document → its changed pages, which its fields have to follow. */
  changes: Map<string, ApplyManifestResult>;
}> {
  const sourceDocuments = await getEnvelopeDocuments(params.envelope);
  if (sourceDocuments.length === 0) {
    throw new APIError('This document has no file yet, so it cannot be saved as a template.', 409);
  }

  const documents: TemplateDocument[] = [];
  const documentIdMap = new Map<string, string>();
  const changes = new Map<string, ApplyManifestResult>();

  for (const sourceDoc of sourceDocuments) {
    const fileName = sourceDoc.original_filename || sourceDoc.display_name || 'template.pdf';
    const sourceRecord = (await kv.get(
      EsignKeys.PREFIX_DOCUMENT + sourceDoc.document_id,
    )) as EsignDocument | null;
    // A sent document's file holds its page changes, and its fields stand on
    // them. A draft's are still to be made, on the file as it was uploaded: a
    // sending that failed may have left a prepared copy in its place.
    const isDraft = params.envelope.status === 'draft';
    const storagePath =
      (isDraft && sourceRecord?.original_storage_path) ||
      sourceRecord?.storage_path ||
      sourceDoc.storage_path;
    if (!storagePath) {
      throw new APIError(
        `The file "${fileName}" is no longer in storage, so the template was not saved.`,
        409,
      );
    }

    const sourceBuffer = await downloadDocument(storagePath);
    if (!sourceBuffer) {
      throw new Error(
        `The file "${fileName}" could not be read, so the template was not saved. Please try again.`,
      );
    }

    let bufferToPersist = sourceBuffer;
    const changesKey = EsignKeys.envelopeDocumentManifest(params.envelopeId, sourceDoc.document_id);
    const manifest = isDraft ? ((await kv.get(changesKey)) as PageManifest | null) : null;
    if (manifest) {
      const changed = await applyManifest(sourceBuffer, manifest);
      bufferToPersist = changed.pdfBuffer;
      changes.set(sourceDoc.document_id, changed);
    }

    const documentId = crypto.randomUUID();
    const { path, error } = await uploadDocument(
      params.firmId,
      documentId,
      bufferToPersist,
      fileName,
      'application/pdf',
    );
    if (error || !path) {
      throw new Error(
        `The file "${fileName}" could not be copied, so the template was not saved. Please try again.`,
      );
    }

    const createdAt = new Date().toISOString();
    const pageCount = await extractPageCount(bufferToPersist);
    await createDocument({
      id: documentId,
      firm_id: params.firmId,
      storage_path: path,
      original_filename: fileName,
      page_count: pageCount,
      hash: await calculateHash(bufferToPersist),
      created_at: createdAt,
    });

    documents.push({
      documentId,
      order: sourceDoc.order,
      displayName: sourceDoc.display_name || sourceDoc.original_filename,
      originalFilename: fileName,
      pageCount,
      storagePath: path,
    });
    documentIdMap.set(sourceDoc.document_id, documentId);
  }

  return {
    documents: documents.sort((a, b) => a.order - b.order),
    documentIdMap,
    changes,
  };
}

async function buildTemplateSnapshotFromEnvelope(envelopeId: string): Promise<{
  recipients: TemplateRecipient[];
  documents: TemplateDocument[];
  fields: TemplateField[];
  signingMode: 'sequential' | 'parallel';
  defaultMessage?: string;
  defaultExpiryDays: number;
}> {
  const envelope = (await kv.get(EsignKeys.envelope(envelopeId))) as EsignEnvelope | null;
  if (!envelope) {
    throw new APIError('This document no longer exists, so it cannot be saved as a template.', 404);
  }

  const signerIds: string[] =
    ((await kv.get(EsignKeys.envelopeSigners(envelopeId))) as string[] | null) ?? [];
  const signers = (
    await Promise.all(signerIds.map((id: string) => kv.get(EsignKeys.PREFIX_SIGNER + id)))
  ).filter(Boolean) as EsignSigner[];
  const draftSigners =
    (
      envelope as EsignEnvelope & {
        draft_signers?: Array<{
          recipientKey?: string;
          name?: string;
          email?: string;
          role?: string;
          order?: number;
          otpRequired?: boolean;
          accessCode?: string;
          kind?: 'signer' | 'witness' | 'cc';
        }>;
      }
    ).draft_signers ?? [];

  const { recipients, recipientKeyToIndex } = normaliseTemplateRecipients(signers, draftSigners);
  const { documents, documentIdMap, changes } = await cloneEnvelopeDocumentsToTemplate({
    envelopeId,
    envelope,
    firmId: envelope.firm_id ?? 'standalone',
  });
  const primaryTemplateDocumentId = documents[0]?.documentId;

  const placed = (await loadEnvelopeFields(envelopeId)).flatMap((field) => {
    const changed = changes.get(field.document_id ?? envelope.document_id);
    return changed ? moveFields([field], changed) : [field];
  });
  const fields = placed.map((field) => ({
    // Kept so conditional rules / formulas that name this field can be
    // re-pointed when the template is applied (they were left dangling).
    key: field.id,
    type: field.type,
    page: field.page,
    x: field.x,
    y: field.y,
    width: field.width,
    height: field.height,
    required: field.required ?? true,
    recipientIndex: field.signer_id ? (recipientKeyToIndex.get(field.signer_id) ?? 0) : 0,
    documentId:
      documentIdMap.get(field.document_id ?? envelope.document_id) ?? primaryTemplateDocumentId,
    metadata: field.metadata,
  }));

  return {
    recipients,
    documents,
    fields,
    signingMode: envelope.signing_mode || 'sequential',
    defaultMessage: envelope.message || undefined,
    defaultExpiryDays: deriveTemplateExpiryDays(envelope),
  };
}

// ============================================================================
// CREATE / SYNC FROM ENVELOPE
// ============================================================================

export async function createTemplateFromEnvelope(params: {
  envelopeId: string;
  name: string;
  description?: string;
  category?: string;
  createdBy: string;
}): Promise<EsignTemplateRecord> {
  const snapshot = await buildTemplateSnapshotFromEnvelope(params.envelopeId);
  return createTemplate({
    name: params.name,
    description: params.description,
    category: params.category,
    signingMode: snapshot.signingMode,
    defaultMessage: snapshot.defaultMessage,
    defaultExpiryDays: snapshot.defaultExpiryDays,
    recipients: snapshot.recipients,
    documents: snapshot.documents,
    fields: snapshot.fields,
    createdBy: params.createdBy,
  });
}

export async function syncTemplateFromEnvelope(params: {
  templateId: string;
  envelopeId: string;
  name?: string;
  description?: string;
  category?: string;
}): Promise<EsignTemplateRecord | null> {
  const existing = await getTemplate(params.templateId);
  if (!existing) return null;

  const snapshot = await buildTemplateSnapshotFromEnvelope(params.envelopeId);
  return updateTemplate(params.templateId, {
    name: params.name?.trim() || existing.name,
    description: params.description?.trim() || existing.description,
    category: params.category?.trim() || existing.category,
    signingMode: snapshot.signingMode,
    defaultMessage: snapshot.defaultMessage,
    defaultExpiryDays: snapshot.defaultExpiryDays,
    recipients: snapshot.recipients,
    documents: snapshot.documents,
    fields: snapshot.fields,
  });
}

// ============================================================================
// TEMPLATE -> ENVELOPE DOCUMENT CLONING
// ============================================================================

export async function cloneTemplateDocumentsToEnvelope(params: {
  template: EsignTemplateRecord;
  firmId: string;
  addedByUserId?: string;
}): Promise<{
  primaryDocumentId: string;
  documents: EsignEnvelopeDocumentRef[];
  documentMap: Record<string, string>;
}> {
  const sortedDocs = [...(params.template.documents || [])].sort((a, b) => a.order - b.order);
  if (sortedDocs.length === 0) {
    throw new Error('This template does not have a saved source document yet.');
  }

  const documents: EsignEnvelopeDocumentRef[] = [];
  const documentMap: Record<string, string> = {};

  for (const templateDoc of sortedDocs) {
    const fileName = templateDoc.originalFilename || templateDoc.displayName || 'template.pdf';
    const buffer = await downloadDocument(templateDoc.storagePath);
    if (!buffer) {
      throw new Error(`The template's file "${fileName}" could not be read. Please try again.`);
    }

    const documentId = crypto.randomUUID();
    const { path, error } = await uploadDocument(
      params.firmId,
      documentId,
      buffer,
      fileName,
      'application/pdf',
    );
    if (error || !path) {
      throw new Error(`The template's file "${fileName}" could not be copied. Please try again.`);
    }

    const createdAt = new Date().toISOString();
    const pageCount = await extractPageCount(buffer);
    await createDocument({
      id: documentId,
      firm_id: params.firmId,
      storage_path: path,
      original_filename: fileName,
      page_count: pageCount,
      hash: await calculateHash(buffer),
      created_at: createdAt,
    });

    documents.push({
      document_id: documentId,
      order: documents.length,
      display_name: templateDoc.displayName || templateDoc.originalFilename,
      original_filename: fileName,
      page_count: pageCount,
      storage_path: path,
      added_at: createdAt,
      added_by_user_id: params.addedByUserId,
    });
    documentMap[templateDoc.documentId] = documentId;
  }

  return {
    primaryDocumentId: documents[0].document_id,
    documents,
    documentMap,
  };
}
