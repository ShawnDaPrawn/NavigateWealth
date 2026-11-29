/**
 * Form builder: the firm's branded forms and letters, pre-filled with a
 * client's details. One form opens in the builder as a page of its own
 * (?build=<id>).
 *
 * Loaded lazily by ComplianceModule, so the builder stays out of the module's
 * first chunk.
 */
import { Suspense } from 'react';
import { FormsWorkspace } from '../resources';
import { LoadingRows } from './parts';

export default function FormsTab() {
  return (
    <Suspense fallback={<LoadingRows label="Loading the form builder" />}>
      <FormsWorkspace rootLabel="Form builder" />
    </Suspense>
  );
}
