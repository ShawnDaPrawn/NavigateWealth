/**
 * A client's PDF download, made at the moment they ask for it: the portfolio
 * schedule on Policies, the report on Home. `make` builds the document; it
 * loads the PDF code itself, so nothing heavy loads before the click.
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import type { jsPDF } from 'jspdf';
import { navigateWealthPdfSaveFileName } from '@/utils/pdfPrintTitle';
import { BTN_S } from './ui/nw';

interface Props {
  label: string;
  /** Shown while the file is made, e.g. "Preparing your schedule". */
  busyLabel: string;
  /** What could not be made, e.g. "Your schedule". */
  noun: string;
  /** Null until the data the file needs has loaded. */
  make: (() => Promise<{ doc: jsPDF; fileName: string }>) | null;
  /** The client's plan could not be loaded, so the file cannot be made. */
  failed?: boolean;
  onRetry?: () => void;
}

export function DownloadPdfButton({
  label,
  busyLabel,
  noun,
  make,
  failed = false,
  onRetry,
}: Props) {
  const [state, setState] = useState<'idle' | 'working' | 'failed'>('idle');

  async function download() {
    if (!make) return;
    setState('working');
    try {
      const { doc, fileName } = await make();
      doc.save(navigateWealthPdfSaveFileName(fileName));
      setState('idle');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <button
        type="button"
        onClick={() => void download()}
        disabled={!make || state === 'working'}
        className={BTN_S}
      >
        <Download className="h-[18px] w-[18px]" aria-hidden="true" />
        {state === 'working' ? busyLabel : !make && !failed ? 'Loading your plan' : label}
      </button>
      {failed && (
        <div className="flex max-w-xs flex-col items-start gap-1 sm:items-end">
          <p role="alert" className="text-[12px] text-[#b91c1c]">
            Your plan could not be loaded, so {noun.toLowerCase()} cannot be made yet.
            {!onRetry && ' Try again later.'}
          </p>
          {onRetry && (
            <button className={BTN_S} type="button" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}
      {state === 'failed' && (
        <p role="alert" className="text-[12px] text-[#b91c1c]">
          {noun} could not be made. Try again.
        </p>
      )}
    </div>
  );
}
