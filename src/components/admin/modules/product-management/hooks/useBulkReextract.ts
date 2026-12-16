/**
 * useBulkReextract — reading every one of a provider's policy documents again,
 * so that benefit names added since are applied (`POST
 * /integrations/policy-extraction/bulk-reextract`). `start` asks for a preview
 * (how many documents); `dialog` is what `BulkReextractDialog` shows, and its
 * `onExecute` runs the extraction, streaming progress as it goes.
 *
 * Moved unchanged from Document AI's terminology card when the benefit names
 * moved onto the provider's page.
 */
import { useCallback, useState } from 'react';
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

export function useBulkReextract() {
  // Bulk re-extract state
  const [bulkReextractProvider, setBulkReextractProvider] = useState<BulkProvider | null>(null);
  const [isBulkExtracting, setIsBulkExtracting] = useState(false);
  const [bulkPreview, setBulkPreview] = useState<BulkPreview | null>(null);
  const [bulkResults, setBulkResults] = useState<BulkResults | null>(null);
  // Streaming progress state
  const [bulkProgress, setBulkProgress] = useState<BulkProgress | null>(null);
  const [streamingResults, setStreamingResults] = useState<StreamingResult[]>([]);

  const getAuthToken = useCallback(async (): Promise<string> => {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token || publicAnonKey;
  }, []);

  const handleBulkReextractPreview = async (providerId: string, providerName: string) => {
    setBulkReextractProvider({ id: providerId, name: providerName });
    setBulkResults(null);
    setBulkPreview(null);
    setIsBulkExtracting(true);

    try {
      const token = await getAuthToken();
      const res = await fetch(`${API_BASE}/policy-extraction/bulk-reextract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ providerId, dryRun: true }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'Failed to preview');
      }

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

    try {
      const token = await getAuthToken();
      const res = await fetch(`${API_BASE}/policy-extraction/bulk-reextract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ providerId: bulkReextractProvider.id, dryRun: false }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'Bulk re-extraction failed');
      }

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

      // Set final results
      if (finalResult) {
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
      }
    } catch (err: unknown) {
      console.error('Bulk re-extract execute error:', err);
      toast.error((err as Error)?.message || 'Bulk re-extraction failed');
      setBulkProgress(null);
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
