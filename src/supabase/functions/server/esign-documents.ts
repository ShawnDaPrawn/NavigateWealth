/**
 * P3.4 — Multi-document envelope helpers
 *
 * Encapsulates the read / write / order operations for an envelope's
 * ordered document list and the send-time concatenation of those PDFs
 * into a single signing PDF.
 *
 * Design notes:
 *   - The legacy single-document field on `EsignEnvelope.document_id`
 *     is kept in sync with `documents[0]` so existing callers (the
 *     certificate renderer, the audit pipeline, the worker) continue
 *     to work without modification.
 *   - Per-document page manifests (P3.3) are honoured during
 *     concatenation so a sender can rotate / drop / reorder pages
 *     inside one document without affecting the others.
 *   - The page-map returned from concatenation is `{ document_id:
 *     { sourcePage: combinedPage } }` so field remapping is
 *     deterministic regardless of input order.
 */

import { PDFDocument, type PDFPage } from 'npm:pdf-lib@1.17.1';
import { documents as records } from './repositories/esign-documents-repository.ts';
import { downloadDocument, uploadPreparedPdf, calculateHash } from './esign-storage.ts';
import { applyManifest, moveFields, type ApplyManifestResult } from './esign-pdf-transform.ts';
import type { FieldRecord } from './esign-route-helpers.ts';
import { getEnvelopeDetails, logAuditEvent } from './esign-services.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';
import type {
  EsignEnvelope,
  EsignEnvelopeDocumentRef,
  EsignEnvelopeDetails,
  EsignField,
} from './esign-types.ts';

const log = createModuleLogger('esign-documents');

/**
 * Resolve the canonical, ordered document list for an envelope. Falls
 * back to a single-element array built from the legacy primary document
 * record so callers don't have to special-case "old envelopes".
 */
export async function getEnvelopeDocuments(
  envelope: EsignEnvelope,
): Promise<EsignEnvelopeDocumentRef[]> {
  const stored = await records.orderedList(envelope.id);
  if (Array.isArray(stored) && stored.length > 0) {
    return [...stored].sort((a, b) => a.order - b.order);
  }
  // Synthesise a single-document list from the legacy primary record so
  // multi-document code paths can treat every envelope uniformly.
  if (envelope.document_id) {
    const doc = await records.document(envelope.document_id);
    if (doc) {
      return [
        {
          document_id: doc.id,
          order: 0,
          display_name: doc.original_filename,
          original_filename: doc.original_filename,
          page_count: doc.page_count ?? 0,
          storage_path: doc.storage_path,
          added_at: envelope.created_at,
        },
      ];
    }
  }
  return [];
}

/**
 * Persist the ordered document list and keep `envelope.document_id`
 * pointing at `documents[0]` so legacy readers continue to work.
 */
export async function setEnvelopeDocuments(
  envelopeId: string,
  documents: EsignEnvelopeDocumentRef[],
): Promise<void> {
  const sorted = [...documents]
    .sort((a, b) => a.order - b.order)
    .map((d, idx) => ({ ...d, order: idx }));
  await records.saveOrder(envelopeId, sorted);
}

/**
 * Append a freshly-uploaded document to the envelope's ordered list.
 * Caller is responsible for first creating the document record under
 * `EsignKeys.PREFIX_DOCUMENT + documentId` (the standard upload route
 * already does this).
 */
export async function appendEnvelopeDocument(
  envelopeId: string,
  ref: Omit<EsignEnvelopeDocumentRef, 'order' | 'added_at'>,
  addedByUserId?: string,
): Promise<EsignEnvelopeDocumentRef[]> {
  const envelope = await records.envelope(envelopeId);
  if (!envelope) throw new Error(`Envelope ${envelopeId} not found`);
  const current = await getEnvelopeDocuments(envelope);
  const next: EsignEnvelopeDocumentRef[] = [
    ...current,
    {
      ...ref,
      order: current.length,
      added_at: new Date().toISOString(),
      added_by_user_id: addedByUserId,
    },
  ];
  await setEnvelopeDocuments(envelopeId, next);
  return next;
}

/**
 * Remove a document from an envelope. Refuses to remove the last one
 * because every envelope must have at least one document. Fields
 * scoped to the removed document are dropped at send-time by the
 * materialiser, but we also prune them eagerly here so the studio's
 * field-count badge stays accurate.
 */
export async function removeEnvelopeDocument(
  envelopeId: string,
  documentId: string,
): Promise<EsignEnvelopeDocumentRef[]> {
  const envelope = await records.envelope(envelopeId);
  if (!envelope) throw new Error(`Envelope ${envelopeId} not found`);
  const current = await getEnvelopeDocuments(envelope);
  if (current.length <= 1) {
    throw new Error('Cannot remove the last document from an envelope');
  }
  const next = current.filter((d) => d.document_id !== documentId);
  await setEnvelopeDocuments(envelopeId, next);
  // Drop fields anchored to the removed document so the studio doesn't
  // show ghost placements. The list holds field IDS (getEnvelopeDetails
  // resolves them); this used to read it as objects and write objects back.
  const details = await getEnvelopeDetails(envelopeId);
  const fields: EsignField[] = details?.fields ?? [];
  const isOnRemovedDoc = (f: EsignField) => (f.document_id ?? envelope.document_id) === documentId;
  const removed = fields.filter(isOnRemovedDoc);
  if (removed.length > 0) {
    await records.removeFields(
      envelopeId,
      fields.filter((f) => !isOnRemovedDoc(f)).map((f) => f.id),
      removed,
    );
  }
  // Best-effort manifest cleanup (ok if it didn't exist).
  try {
    await records.removeDocumentManifest(envelopeId, documentId);
  } catch {
    /* noop */
  }
  return next;
}

/**
 * Reorder the envelope's documents. Caller passes the desired ordering
 * as an array of document_ids. Unknown / missing ids are ignored so
 * stale clients can't accidentally drop documents.
 */
export async function reorderEnvelopeDocuments(
  envelopeId: string,
  orderedDocumentIds: string[],
): Promise<EsignEnvelopeDocumentRef[]> {
  const envelope = await records.envelope(envelopeId);
  if (!envelope) throw new Error(`Envelope ${envelopeId} not found`);
  const current = await getEnvelopeDocuments(envelope);
  const byId = new Map(current.map((d) => [d.document_id, d]));
  const next: EsignEnvelopeDocumentRef[] = [];
  for (const id of orderedDocumentIds) {
    const doc = byId.get(id);
    if (doc) {
      next.push({ ...doc, order: next.length });
      byId.delete(id);
    }
  }
  // Preserve any docs the caller forgot at the end so we never lose data.
  for (const leftover of byId.values()) {
    next.push({ ...leftover, order: next.length });
  }
  await setEnvelopeDocuments(envelopeId, next);
  return next;
}

export interface ConcatenationResult {
  pdfBuffer: Uint8Array;
  totalPageCount: number;
  /** `pageMap[document_id][page of the document as it is sent] = combinedPage`. */
  pageMap: Record<string, Record<number, number>>;
  /** The documents whose pages were changed. `moveFields` puts their fields on those. */
  changes: Record<string, ApplyManifestResult>;
  perDocumentPageCounts: Record<string, number>;
}

/**
 * Concatenate every document in the envelope (in `documents[].order`)
 * into a single PDF, applying any per-document page manifest along the
 * way. Returns both the merged PDF buffer and the page-mapping needed
 * to remap fields.
 */
export async function concatenateEnvelopeDocuments(
  envelopeId: string,
  documents: EsignEnvelopeDocumentRef[],
): Promise<ConcatenationResult> {
  if (documents.length === 0) {
    throw new Error('Cannot concatenate an empty document list');
  }
  const merged = await PDFDocument.create();
  const pageMap: Record<string, Record<number, number>> = {};
  const perDocumentPageCounts: Record<string, number> = {};
  const changes: ConcatenationResult['changes'] = {};
  let combinedPageCursor = 0;

  for (const doc of documents) {
    // A document that cannot be read used to be SKIPPED, so the envelope
    // went out without it and with its fields dropped. The only caller is the
    // send path, which turns this into a failed send with nothing sent.
    const sourceBuffer = await downloadDocument(doc.storage_path);
    if (!sourceBuffer) {
      throw new Error(`Document ${doc.display_name || doc.document_id} could not be downloaded`);
    }
    let bufferToUse = sourceBuffer;
    // Apply per-document manifest (rotate/reorder/delete) if present.
    const manifest = await records.documentManifest(envelopeId, doc.document_id);
    if (manifest) {
      changes[doc.document_id] = await applyManifest(sourceBuffer, manifest);
      bufferToUse = changes[doc.document_id].pdfBuffer;
    }
    let src: PDFDocument;
    try {
      src = await PDFDocument.load(bufferToUse, { ignoreEncryption: true });
    } catch (err) {
      throw new Error(
        `Document ${doc.display_name || doc.document_id} could not be read as a PDF: ${getErrMsg(err)}`,
        { cause: err },
      );
    }
    const pageIndices = src.getPageIndices();
    const copied = await merged.copyPages(src, pageIndices);
    const docMap: Record<number, number> = {};
    copied.forEach((page: PDFPage, idx: number) => {
      // copyPages preserves /Rotate. applyManifest updates that metadata,
      // so zeroing it here would turn the page away from its fields.
      merged.addPage(page);
      const sourcePageNumber = idx + 1;
      combinedPageCursor += 1;
      docMap[sourcePageNumber] = combinedPageCursor;
    });
    pageMap[doc.document_id] = docMap;
    perDocumentPageCounts[doc.document_id] = copied.length;
  }

  const pdfBuffer = await merged.save();
  return {
    pdfBuffer,
    totalPageCount: merged.getPageCount(),
    pageMap,
    changes,
    perDocumentPageCounts,
  };
}

/** The prepared bytes and metadata must agree before any signer can be invited. */
async function saveSigningCopy(envelope: EsignEnvelope, pdf: Uint8Array, count: number) {
  const path = await uploadPreparedPdf('signing', envelope.id, pdf);
  await records.recordMaterialisation(envelope.document_id, path, count, await calculateHash(pdf));
}

/** Remap the wizard's field placements to exactly the pages in the signing PDF. */
export async function prepareSigningDocuments(
  envelope: EsignEnvelopeDetails,
  documents: EsignEnvelopeDocumentRef[],
  fields: FieldRecord[],
) {
  const envelopeId = envelope.id;

  if (documents.length > 1) {
    const result = await concatenateEnvelopeDocuments(envelopeId, documents);
    const mapped = fields.flatMap((field) => {
      const id = typeof field.document_id === 'string' ? field.document_id : envelope.document_id;
      const changed = result.changes[id];
      return (changed ? moveFields([field], changed) : [field]).flatMap((moved) => {
        const page = result.pageMap[id]?.[Number(moved.page)];
        return page == null ? [] : [{ ...moved, page }];
      });
    });
    await saveSigningCopy(envelope, result.pdfBuffer, result.totalPageCount);
    await logAuditEvent({
      envelopeId,
      actorType: 'system',
      action: 'envelope_materialised',
      metadata: {
        documentCount: documents.length,
        totalPageCount: result.totalPageCount,
        droppedFields: fields.length - mapped.length,
        perDocumentPageCounts: result.perDocumentPageCounts,
      },
    });
    return mapped;
  }

  const manifest = await records.documentManifest(envelopeId, envelope.document_id);
  const doc = envelope.document;
  if (!manifest) {
    // A previous send may have prepared a copy before failing at the signer step.
    // If the sender has since cleared those edits, use the original again.
    if (doc?.original_storage_path) {
      const source = await downloadDocument(doc.original_storage_path);
      if (!source) throw new Error('Source document unavailable');
      await records.restoreSource(
        doc,
        (await PDFDocument.load(source)).getPageCount(),
        await calculateHash(source),
      );
    }
    return fields;
  }
  if (!doc?.storage_path) throw new Error('Missing source document');
  // A retry always starts with the original, so rotation and reordering apply once.
  const source = await downloadDocument(doc.original_storage_path ?? doc.storage_path);
  if (!source) throw new Error('Source document unavailable');
  const result = await applyManifest(source, manifest);
  const mapped = moveFields(fields, result);
  await saveSigningCopy(envelope, result.pdfBuffer, result.pageCount);
  await logAuditEvent({
    envelopeId,
    actorType: 'system',
    action: 'page_manifest_materialised',
    metadata: {
      originalPageCount: doc.original_page_count ?? doc.page_count,
      materialisedPageCount: result.pageCount,
      droppedFields: fields.length - mapped.length,
    },
  });
  return mapped;
}

/**
 * Puts a draft back as it was read before its sending, which stopped half way: by
 * then the record can name the prepared copy, and the fields stand on its pages.
 * Sent again from there, the pages and the fields would be changed a second time.
 */
export async function restoreDraft(before: EsignEnvelopeDetails): Promise<void> {
  try {
    const now = await getEnvelopeDetails(before.id);
    if (now?.status !== 'draft') return;
    await records.clearDraftFields(before.id, now.fields ?? []);
    await records.restoreDraft(before.id, before.document ?? null, before.fields ?? []);
  } catch (error) {
    log.error(`Draft ${before.id} could not be put back after a sending that failed:`, error);
  }
}
