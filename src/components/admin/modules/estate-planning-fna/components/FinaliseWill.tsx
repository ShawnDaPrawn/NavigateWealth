import { useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useConfirm } from '../../../../shared/useConfirm';
import { Button } from '../../../../ui/button';
import { api } from '../../../../../utils/api';
import type { WillSummary } from '../hooks/useClientWills';
import { writtenWill } from '../utils/writtenWill';
import type { LivingWillData, WillData } from './WillDraftingTypes';
import { checkBeforeFinal } from './willWizardValidation';

/**
 * "Finalise" on a drafted will. From then on its text stays as it is, and a
 * signed copy can be attached, which the server refuses for a draft. A will
 * that still misses something stays a draft, and says what is missing. What the
 * form only advises, such as an executor, is named in the question.
 */
export function FinaliseWill({ will, onDone }: { will: WillSummary; onDone: () => void }) {
  const { confirm, confirmDialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const address = `/estate-planning-fna/wills/${will.id}`;

  const finalise = async () => {
    setBusy(true);
    try {
      const stored = await api.get<{ data?: { data?: WillData & LivingWillData } }>(address);
      const answers = stored.data?.data;
      if (!answers) throw new Error('The will could not be read');
      const { missing, advised } = writtenWill(answers)
        ? { missing: [], advised: [] }
        : checkBeforeFinal(will.type === 'living_will', answers);
      if (missing.length > 0) {
        toast.error('This will is not complete yet', { description: missing.join('. ') });
        return;
      }
      const agreed = await confirm({
        title: 'Finalise this will?',
        description:
          (advised.length > 0 ? `Please check first: ${advised.join('. ')}. ` : '') +
          'Its text can no longer be changed after this. You can then attach the signed copy.',
        confirmLabel: 'Finalise',
      });
      if (!agreed) return;
      await api.put(`${address}/finalize`, {});
      toast.success('The will is final. Attach the signed copy once it is signed.');
      onDone();
    } catch (error) {
      const description = error instanceof Error ? error.message : undefined;
      toast.error('The will could not be finalised', { description });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => void finalise()} disabled={busy}>
        {busy ? (
          <Loader2 className="h-4 w-4 mr-1 animate-spin" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="h-4 w-4 mr-1" aria-hidden="true" />
        )}
        Finalise
      </Button>
      {confirmDialog}
    </>
  );
}
