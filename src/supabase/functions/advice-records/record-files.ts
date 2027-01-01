/**
 * Where a finished record's PDF is kept (GUIDELINES §25.4): one copy that
 * belongs to the record, and one in the documents of each client, where the
 * adviser and the client look for it. The record's own copy is the one that
 * was issued, whatever later happens to the list of documents.
 *
 * @module advice-records/record-files
 */
import type { SupabaseClient } from '../server/supabase-sdk.ts';
import {
  CLIENT_DOCUMENTS_BUCKET,
  clientDocuments,
} from '../server/repositories/client-documents-repository.ts';
import { recordReference } from '../../../shared/advice-records/record.ts';
import { recordFileName, type StoredRecord } from './record-store.ts';

export interface RecordFiles {
  /** A PDF unless `mediaType` says otherwise. */
  put(path: string, bytes: Uint8Array, mediaType?: string): Promise<void>;
  get(path: string): Promise<Uint8Array>;
  remove(paths: string[]): Promise<void>;
}

export function createSupabaseRecordFiles(client: () => SupabaseClient): RecordFiles {
  const bucket = () => client().storage.from(CLIENT_DOCUMENTS_BUCKET);
  return {
    async put(path, bytes, mediaType = 'application/pdf') {
      // The same bytes may be sent again when an earlier try stopped half way.
      const { error } = await bucket().upload(path, bytes, {
        contentType: mediaType,
        upsert: true,
      });
      if (error) throw new Error(`The record could not be stored: ${error.message}`);
    },
    async get(path) {
      const { data, error } = await bucket().download(path);
      if (error || !data) throw new Error(`The record could not be read: ${error?.message}`);
      return new Uint8Array(await data.arrayBuffer());
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await bucket().remove(paths);
      if (error) throw new Error(`The files could not be removed: ${error.message}`);
    },
  };
}

/** Named by its own fingerprint, so two people who finish at once never write over each other. */
export const ownPath = (id: string, fingerprint: string) =>
  `advice-records/${id}/${fingerprint}.pdf`;

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Puts a finished record with each client's documents. Its ids come from the
 * record, so doing it twice leaves one document, not two.
 */
export async function fileWithClients(
  files: RecordFiles,
  record: StoredRecord,
  bytes: Uint8Array,
  by: string,
): Promise<void> {
  const reference = recordReference(record.number);
  const fileName = recordFileName(reference, record.version, record.content);
  const at = record.finalisedAt ?? record.updatedAt;
  for (const { clientId } of record.content.people) {
    const id = `doc_roa_${record.id}`;
    if (await clientDocuments.get(clientId, id)) continue;
    const filePath = `${clientId}/${record.id}_${fileName}`;
    await files.put(filePath, bytes);
    await clientDocuments.put({
      id,
      userId: clientId,
      type: 'document',
      title: `Record of Advice ${reference}${record.version > 1 ? `, version ${record.version}` : ''}`,
      uploadDate: at,
      productCategory: 'General',
      policyNumber: '',
      status: 'new',
      isFavourite: false,
      uploadedBy: by,
      subcategory: 'Record of Advice',
      fileName,
      fileSize: bytes.byteLength,
      filePath,
      description: record.topics.join(', '),
    });
  }
}
