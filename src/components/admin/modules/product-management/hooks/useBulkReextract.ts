/**
 * useBulkReextract — reading every one of a provider's policy documents again,
 * so that benefit names added since are applied (`POST
 * /integrations/policy-extraction/bulk-reextract`). `start` asks for a preview
 * (how many documents); `dialog` is what `BulkReextractDialog` shows, and its
 * `onExecute` runs the extraction, streaming progress as it goes.
 *
 * Reading a document takes 10 to 30 seconds, so a long run can be cut off
 * before its last line; the dialog then says what was read and what was not.
 */
import { useState } from 'react';
import { toast } from 'sonner';

import { createClient } from '../../../../../utils/supabase/client';
import { publicAnonKey } from '../../../../../utils/supabase/info';
import {
  API_BASE,
  type BulkPreview,
  type BulkProgress,
  type BulkProvider,
  type BulkResults,
  type StreamingResult,
} from '../components/documentMappingModel';

/** Asks for a preview or a run; a refusal is thrown in the server's own words. */
async function postBulkReextract(
  body: { providerId: string; dryRun: boolean },
  fallback: string,
): Promise<Response> {
  const {
    data: { session },
  } = await createClient().auth.getSession();
  const res = await fetch(`${API_BASE}/policy-extraction/bulk-reextract`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session?.access_token || publicAnonKey}`,
    },
    body: JSON.stringify(body),
  });
  if (res.ok) return res;
  const refusal = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new Error(refusal?.error || fallback);
}

export function useBulkReextract() {
  // Bulk re-extract state
  const [bulkReextractProvider, setBulkReextractProvider] = useState<BulkProvider | null>(null);
  const [isBulkExtracting, setIsBulkExtracting] = useState(false);
  const [bulkPreview, setBulkPreview] = useState<BulkPreview | null>(null);
  const [bulkResults, setBulkResults] = useState<BulkResults | null>(null);
  // Streaming progress state
  const [bulkProgress, setBulkProgress] = useState<BulkProgress | null>(null);
  const [streamingResults, setStreamingResults] = useState<StreamingResult[]>([]);

  const handleBulkReextractPreview = async (providerId: string, providerName: string) => {
    setBulkReextractProvider({ id: providerId, name: providerName });
    setBulkResults(null);
    setBulkPreview(null);
    setIsBulkExtracting(true);

    try {
      const res = await postBulkReextract(
        { providerId, dryRun: true },
        'The documents could not be counted. Try again in a moment.',
      );
      const data = await res.json();
      setBulkPreview({
        candidateCount: data.candidateCount,
        candidates: data.candidates || [],
      });
    } catch (err: unknown) {
      console.error('Bulk re-extract preview error:', err);
      toast.error((err as Error)?.message || 'Failed to preview bulk re-extraction');
      setBulkReextractProvider(null);
    } finally {
      setIsBulkExtracting(false);
    }
  };

  const handleBulkReextractExecute = async () => {
    if (!bulkReextractProvider) return;
    setIsBulkExtracting(true);
    setBulkPreview(null);
    setBulkProgress({
      current: 0,
      total: bulkPreview?.candidateCount || 0,
      currentFileName: '',
      currentStatus: 'starting',
      completedTimestamps: [],
      startedAt: Date.now(),
    });
    setStreamingResults([]);

    // What has come back so far, for a run that is cut off.
    let started = false;
    const soFar = { total: bulkPreview?.candidateCount || 0, read: 0, succeeded: 0, failed: 0 };

    try {
      const res = await postBulkReextract(
        { providerId: bulkReextractProvider.id, dryRun: false },
        'The documents could not be read again. Try again in a moment.',
      );
      started = true;

      // Read NDJSON stream
      const reader = res.body?.getReader();
      if (!reader) throw new Error('No response stream');

      const decoder = new TextDecoder();
      let buffer = '';
      let finalResult: { totalProcessed: number; successCount: number; failCount: number } | null =
        null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const event = JSON.parse(line);

            if (event.type === 'progress') {
              setBulkProgress((prev) =>
                prev
                  ? {
                      ...prev,
                      current: event.current,
                      total: event.total,
                      currentFileName: event.fileName || '',
                      currentStatus: 'processing',
                    }
                  : {
                      current: event.current,
                      total: event.total,
                      currentFileName: event.fileName || '',
                      currentStatus: 'processing',
                      completedTimestamps: [],
                      startedAt: Date.now(),
                    },
              );
            } else if (event.type === 'result') {
              soFar.read += 1;
              if (event.status === 'completed') soFar.succeeded += 1;
              else if (event.status === 'failed') soFar.failed += 1;
              setBulkProgress((prev) =>
                prev
                  ? {
                      ...prev,
                      current: event.current,
                      currentFileName: event.fileName || '',
                      currentStatus: event.status,
                      completedTimestamps: [...prev.completedTimestamps, Date.now()],
                    }
                  : null,
              );
              setStreamingResults((prev) => [
                ...prev,
                {
                  policyId: event.policyId,
                  fileName: event.fileName || '',
                  status: event.status,
                  confidence: event.confidence,
                  error: event.error,
                },
              ]);
            } else if (event.type === 'complete') {
              finalResult = {
                totalProcessed: event.totalProcessed,
                successCount: event.successCount,
                failCount: event.failCount,
              };
            }
          } catch {
            // Skip malformed lines
          }
        }
      }

      if (!finalResult) throw new Error('The run ended before its last line');

      setBulkResults({
        ...finalResult,
        results: [], // Results are in streamingResults
      });
      setBulkProgress(null);

      if (finalResult.failCount === 0) {
        toast.success(`All ${finalResult.successCount} policies re-extracted successfully`);
      } else {
        toast.warning(`${finalResult.successCount} succeeded, ${finalResult.failCount} failed`);
      }
    } catch (err: unknown) {
      console.error('Bulk re-extract execute error:', err);
      setBulkProgress(null);
      if (started) {
        setBulkResults({
          totalProcessed: soFar.read,
          successCount: soFar.succeeded,
          failCount: soFar.failed,
          unreadCount: Math.max(0, soFar.total - soFar.read),
          results: [],
        });
        toast.error('Reading the documents stopped before the end.');
      } else {
        toast.error((err as Error)?.message || 'The documents could not be read again.');
      }
    } finally {
      setIsBulkExtracting(false);
    }
  };

  return {
    start: handleBulkReextractPreview,
    /** Counting this provider's documents for the preview (not yet reading them). */
    findingFor: (providerId: string) =>
      isBulkExtracting && !bulkProgress && bulkReextractProvider?.id === providerId,
    dialog: {
      bulkReextractProvider,
      setBulkReextractProvider,
      bulkPreview,
      setBulkPreview,
      bulkResults,
      setBulkResults,
      bulkProgress,
      setBulkProgress,
      streamingResults,
      setStreamingResults,
      isBulkExtracting,
      onExecute: handleBulkReextractExecute,
    },
  };
}
