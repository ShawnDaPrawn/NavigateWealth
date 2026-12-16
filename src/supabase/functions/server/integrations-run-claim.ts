/**
 * A publish's claim on a sync run.
 *
 * Publishing writes a run's changes to policies, then saves the run. A reject
 * (`POST /integrations/inbox/:runId/reject`) or a second publish arriving
 * between those two steps must not win, or a rejected run would have its
 * changes applied anyway. So the publish route first saves the run with
 * `publishingAt` set, conditional on the version it read; a reject or publish
 * that read the same version then fails its own conditional write, and one
 * that reads the claimed run refuses it here. The claim lapses after five
 * minutes, so a publish that died midway does not hold the run for ever.
 *
 * @module server/integrations-run-claim
 */
import type { IntegrationSyncRun } from './integrations-core-types.ts';

/** How long a publish's claim holds a run. Longer than any publish takes. */
export const PUBLISH_CLAIM_MS = 5 * 60 * 1000;

/** A publish of this run is under way. */
export const isPublishing = (run: IntegrationSyncRun, now = Date.now()) =>
  !!run.publishingAt && now - Date.parse(run.publishingAt) < PUBLISH_CLAIM_MS;
