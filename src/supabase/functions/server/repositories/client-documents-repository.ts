/**
 * A client's documents list (`document:{clientId}:{documentId}`), which
 * `documents.ts` serves to the admin and the client portal. This repository
 * is how code outside that module adds an issued document to it: the
 * `reports` function's policy summaries. The metadata shape is the one
 * `documents.ts` writes (`DocumentMetadata`).
 *
 * @module server/repositories/client-documents-repository
 */
import { createKvRepository } from './kv-repository.ts';

/** The bucket `documents.ts` stores uploaded files in. */
export const CLIENT_DOCUMENTS_BUCKET = 'make-91ed8379-documents';

export interface ClientDocumentRecord {
  id: string;
  userId: string;
  type: 'document';
  title: string;
  uploadDate: string;
  productCategory: 'General';
  policyNumber: string;
  status: 'new' | 'viewed';
  isFavourite: boolean;
  uploadedBy: string;
  subcategory?: string;
  fileName: string;
  fileSize: number;
  filePath: string;
  description?: string;
  isHidden?: boolean;
}

const documents = createKvRepository<ClientDocumentRecord>('document:');

export const clientDocuments = {
  put(record: ClientDocumentRecord): Promise<void> {
    return documents.put(`${record.userId}:${record.id}`, record);
  },
  get(clientId: string, documentId: string): Promise<ClientDocumentRecord | null> {
    return documents.get(`${clientId}:${documentId}`);
  },
};
