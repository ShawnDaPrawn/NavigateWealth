/** The queue and the client's list open the same wizard and finish the same draft. */
import { Suspense, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import type { FNAConfig } from '../types';
import { removeIntakeDraft, type IntakeHandoffState } from './intakeHandoff';

interface Props {
  config: FNAConfig;
  handoff: IntakeHandoffState;
  onClose: () => void;
  onFNAComplete?: (fnaId: string, handoff: IntakeHandoffState) => void;
}

function Progress({ children }: { children: string }) {
  return (
    <div role="status" className="flex items-center justify-center py-16 text-nw-text-2">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" />
      {children}
    </div>
  );
}

export function AcceptedIntakeWizard({ config, handoff, onClose, onFNAComplete }: Props) {
  const { Wizard } = config;
  const [finishing, setFinishing] = useState(false);
  // useFNAPublish calls onClose synchronously after onFNAComplete. Don't
  // remount the list with a still-resumable draft while cleanup is in flight.
  const published = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const handlePublished = async (fnaId: string) => {
    if (published.current) return;
    published.current = true;
    setFinishing(true);
    const cleanedUp = await removeIntakeDraft(config, handoff, fnaId);
    if (!mounted.current) return;
    if (!cleanedUp) {
      toast.warning(
        'FNA published. The original draft may still appear in the list. Use the published FNA to avoid a duplicate.',
      );
    }
    onFNAComplete?.(fnaId, handoff);
    onClose();
  };

  if (finishing) return <Progress>Updating the list</Progress>;
  return (
    <Suspense fallback={<Progress>Opening adviser wizard</Progress>}>
      <Wizard
        open
        onClose={() => {
          if (!published.current) onClose();
        }}
        clientId={handoff.clientId}
        clientName={handoff.clientName}
        startAtStep={handoff.initialStep}
        intakePrefill={handoff.inputs}
        onFNAComplete={(fnaId) => void handlePublished(fnaId)}
      />
    </Suspense>
  );
}
