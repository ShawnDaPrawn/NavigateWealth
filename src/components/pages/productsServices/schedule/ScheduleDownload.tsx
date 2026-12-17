/**
 * "Download schedule" on Policies: the portfolio schedule as at the moment the
 * client asks for it. The PDF code loads only on the click.
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { navigateWealthPdfSaveFileName } from '@/utils/pdfPrintTitle';
import type { HomePlan } from '@/components/portal/home/homePlan';
import type { ProductHolding } from '../../portfolio/api';
import { buildSchedule, type OverviewForSchedule } from './scheduleModel';

interface Props {
  clientName: string;
  holdings: ProductHolding[];
  plan: HomePlan | null;
  overview: OverviewForSchedule | null;
}

/**
 * Whether everything the schedule states has loaded. The needs analyses load
 * apart from the profile and policies; a schedule made before they arrive
 * would say "Not reviewed" for a reviewed client.
 */
function readiness(plan: HomePlan | null, overview: OverviewForSchedule | null) {
  if (overview?.fnaFailed) return 'failed';
  if (!plan || !overview || overview.fnaStatuses.some((f) => f.loading)) return 'loading';
  return 'ready';
}

export function ScheduleDownload({ clientName, holdings, plan, overview }: Props) {
  const [state, setState] = useState<'idle' | 'working' | 'failed'>('idle');
  const ready = readiness(plan, overview);

  async function download() {
    if (ready !== 'ready' || !plan || !overview) return;
    setState('working');
    try {
      const schedule = buildSchedule({ clientName, now: new Date(), overview, holdings, plan });
      const { buildSchedulePdf } = await import('./schedulePdf');
      const doc = await buildSchedulePdf(schedule);
      doc.save(navigateWealthPdfSaveFileName(schedule.fileName));
      setState('idle');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void download()}
        disabled={ready !== 'ready' || state === 'working'}
        className="inline-flex min-h-[44px] items-center gap-2 rounded border border-gray-300 bg-white px-4 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {state === 'working'
          ? 'Preparing your schedule'
          : ready === 'loading'
            ? 'Loading your plan'
            : 'Download schedule'}
      </button>
      {ready === 'failed' && (
        <p role="alert" className="text-xs text-red-700">
          Your plan could not be loaded, so your schedule cannot be made yet. Try again later.
        </p>
      )}
      {state === 'failed' && (
        <p role="alert" className="text-xs text-red-700">
          Your schedule could not be made. Try again.
        </p>
      )}
    </div>
  );
}
