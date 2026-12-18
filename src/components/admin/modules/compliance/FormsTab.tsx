/**
 * Forms: the practice's forms and letters, each with a page of its own to
 * fill with a client's details and download (?form=<id>), and the builder
 * where they are made (?build=<id>).
 *
 * Loaded lazily by ComplianceModule, so the builder stays out of the module's
 * first chunk.
 */
import { Suspense } from 'react';
import { FormsWorkspace } from '../resources';
import { LoadingRows } from './parts';

export default function FormsTab() {
  return (
    <Suspense fallback={<LoadingRows label="Loading forms" />}>
      <FormsWorkspace rootLabel="Forms" />
    </Suspense>
  );
}
