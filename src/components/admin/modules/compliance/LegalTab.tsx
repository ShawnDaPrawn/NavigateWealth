/**
 * Legal: the firm's legal documents, each with a draft, a live version and its
 * history. The workspace lives in the Resources module's code, where the
 * public legal pages read from; this tab is where staff manage it.
 *
 * Loaded lazily by ComplianceModule, so the heavy editor stays out of the
 * module's first chunk.
 */
import { Suspense } from 'react';
import { LegalDocumentsManager } from '../resources';
import { LoadingRows } from './parts';

export default function LegalTab() {
  return (
    <Suspense fallback={<LoadingRows label="Loading legal documents" />}>
      <LegalDocumentsManager />
    </Suspense>
  );
}
