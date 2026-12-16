/**
 * A client's PDF download, made at the moment they ask for it: the portfolio
 * schedule on Policies, the report on Home. `make` builds the document; it
 * loads the PDF code itself, so nothing heavy loads before the click.
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import type { jsPDF } from 'jspdf';
import { navigateWealthPdfSaveFileName } from '@/utils/pdfPrintTitle';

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
}

/** What `planReadiness` reads: the overview's needs analyses. */
export interface PlanLoadState {
  fnaStatuses: ReadonlyArray<{ loading?: boolean }>;
  fnaFailed?: boolean;
}

/**
 * Whether the needs analyses a file states have loaded. They load apart from
 * the profile and policies; a file made before they arrive would say "Not
 * reviewed" for a reviewed client.
 */
export function planReadiness(overview: PlanLoadState): 'ready' | 'loading' | 'failed' {
  if (overview.fnaFailed) return 'failed';
  return overview.fnaStatuses.some((f) => f.loading) ? 'loading' : 'ready';
}

export function DownloadPdfButton({ label, busyLabel, noun, make, failed = false }: Props) {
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
        className="inline-flex min-h-[44px] items-center gap-2 rounded border border-gray-300 bg-white px-4 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {state === 'working' ? busyLabel : !make && !failed ? 'Loading your plan' : label}
      </button>
      {failed && (
        <p role="alert" className="text-xs text-red-700">
          Your plan could not be loaded, so {noun.toLowerCase()} cannot be made yet. Try again
          later.
        </p>
      )}
      {state === 'failed' && (
        <p role="alert" className="text-xs text-red-700">
          {noun} could not be made. Try again.
        </p>
      )}
    </div>
  );
}
