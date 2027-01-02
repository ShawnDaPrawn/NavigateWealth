/** Shown in place of the fields while the assistant writes. */
import { Loader2 } from 'lucide-react';
import { DsCard, DsCardBody } from '../../../layout/page';

export function WritingCard({ what }: { what: string }) {
  return (
    <DsCard>
      <DsCardBody className="flex items-start gap-3" role="status">
        <Loader2
          className="mt-0.5 size-5 shrink-0 animate-spin text-nw-violet"
          aria-hidden="true"
        />
        <div className="grid gap-1">
          <p className="m-0 text-[15px] font-semibold text-nw-ink">{what}</p>
          <p className="m-0 text-sm text-nw-text-2">
            This usually takes less than a minute. It is saved even if you leave this page.
          </p>
        </div>
      </DsCardBody>
    </DsCard>
  );
}
