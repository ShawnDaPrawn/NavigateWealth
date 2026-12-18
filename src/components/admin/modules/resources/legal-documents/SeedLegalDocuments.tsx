/**
 * Adds any of the standard legal documents that are missing, each as its
 * first source, and skips those already there. It was "Seed legal documents"
 * in the forms page's menu until 2026-12, when the forms page stopped listing
 * legal documents.
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { DsButton } from '../../../layout/page';
import { resourcesApi } from '../api';
import { resourceKeys } from '../hooks/queryKeys';
import { LEGAL_DOCUMENTS } from '../legal-constants';

export function SeedLegalDocuments() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const seed = async () => {
    setBusy(true);
    try {
      const {
        seeded = 0,
        skipped = 0,
        total = 0,
      } = await resourcesApi.seedLegalDocuments(LEGAL_DOCUMENTS);
      if (seeded > 0) {
        toast.success(`${seeded} legal document${seeded !== 1 ? 's' : ''} added`, {
          description:
            skipped > 0
              ? `${skipped} already existed and were skipped.`
              : `All ${total} are now in place.`,
        });
        void queryClient.invalidateQueries({ queryKey: resourceKeys.legalDocuments() });
        void queryClient.invalidateQueries({ queryKey: resourceKeys.lists() });
      } else {
        toast.info('No legal documents were missing', {
          description: `All ${skipped} were already in place.`,
        });
      }
    } catch (error: unknown) {
      console.error('[SeedLegalDocuments] Seed error:', error);
      toast.error('The missing legal documents could not be added', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <DsButton
      size="sm"
      variant="ghost"
      className="max-sm:min-h-[44px]"
      disabled={busy}
      title="Adds any of the standard legal documents that are missing"
      onClick={() => void seed()}
    >
      {busy ? 'Adding' : 'Add missing documents'}
    </DsButton>
  );
}
