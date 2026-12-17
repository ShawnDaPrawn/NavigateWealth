/**
 * Keeps each policy summary made (GUIDELINES §25.4): the PDF goes into the
 * client's documents, in the same bucket and list as an uploaded document,
 * so what the client was given can be opened again as it was. It is never
 * made again from today's figures.
 *
 * @module reports/policy-summary-store
 */
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import {
  CLIENT_DOCUMENTS_BUCKET,
  clientDocuments,
  type ClientDocumentRecord,
} from '../server/repositories/client-documents-repository.ts';

export interface StoredSummary {
  document: ClientDocumentRecord;
}

export type UploadPdf = (path: string, bytes: Uint8Array) => Promise<void>;

export const uploadToDocuments: UploadPdf = async (path, bytes) => {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { error } = await supabase.storage
    .from(CLIENT_DOCUMENTS_BUCKET)
    .upload(path, bytes, { contentType: 'application/pdf', upsert: false });
  if (error) throw new Error(`The summary could not be stored: ${error.message}`);
};

/** The file name a summary is stored and downloaded under. */
export function summaryFileName(clientName: string, asAt: string): string {
  const name = clientName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Client';
  return `Policy_summary_${name}_${asAt}.pdf`;
}

export async function storePolicySummary(params: {
  clientId: string;
  clientName: string;
  asAt: string;
  bytes: Uint8Array;
  madeBy: string;
  now: Date;
  upload?: UploadPdf;
}): Promise<StoredSummary> {
  const stamp = params.now.getTime();
  const fileName = summaryFileName(params.clientName, params.asAt);
  const filePath = `${params.clientId}/${stamp}_${fileName}`;
  await (params.upload ?? uploadToDocuments)(filePath, params.bytes);
  const document: ClientDocumentRecord = {
    id: `doc_${stamp}`,
    userId: params.clientId,
    type: 'document',
    title: `Policy summary, values as at ${params.asAt}`,
    uploadDate: params.now.toISOString(),
    productCategory: 'General',
    policyNumber: '',
    status: 'new',
    isFavourite: false,
    uploadedBy: params.madeBy,
    subcategory: 'Policy summary',
    fileName,
    fileSize: params.bytes.byteLength,
    filePath,
    description: 'Made by Navigate Wealth from the policies on record.',
  };
  await clientDocuments.put(document);
  return { document };
}
