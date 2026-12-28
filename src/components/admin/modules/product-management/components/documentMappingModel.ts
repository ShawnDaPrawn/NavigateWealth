/**
 * The bulk re-extraction state shapes, read by `useBulkReextract` and
 * `BulkReextractDialog`. The benefit names a provider uses live in
 * `../providerTerms.ts`.
 */
import { projectId } from '../../../../../utils/supabase/info';

export const API_BASE = `https://${projectId}.supabase.co/functions/v1/make-server-91ed8379/integrations`;

/** Provider selected for a bulk re-extraction run. */
export interface BulkProvider {
  id: string;
  name: string;
}

export interface BulkPreview {
  candidateCount: number;
  candidates: Array<{ policyId: string; fileName: string; hasExistingExtraction: boolean }>;
}

export interface BulkResults {
  totalProcessed: number;
  successCount: number;
  failCount: number;
  /** Documents never reached, when the run was cut off before its end. */
  unreadCount?: number;
  results: Array<{ policyId: string; status: string; confidence?: number; error?: string }>;
}

export interface BulkProgress {
  current: number;
  total: number;
  currentFileName: string;
  currentStatus: string;
  /** Timestamps of completed results for ETA calculation */
  completedTimestamps: number[];
  /** Start time for elapsed tracking */
  startedAt: number;
}

export interface StreamingResult {
  policyId: string;
  fileName: string;
  status: string;
  confidence?: number;
  error?: string;
}
