/**
 * "Download schedule" on Policies: the portfolio schedule as at the moment the
 * client asks for it. The PDF code loads only on the click.
 */
import type { HomePlan } from '@/components/portal/home/homePlan';
import { DownloadPdfButton } from '@/components/portal/DownloadPdfButton';
import { planReadiness } from '@/components/portal/planReadiness';
import type { ProductHolding } from '../../portfolio/api';
import { buildSchedule, type OverviewForSchedule } from './scheduleModel';

interface Props {
  clientName: string;
  holdings: ProductHolding[];
  plan: HomePlan | null;
  overview: OverviewForSchedule | null;
  onRetry?: () => void;
}

export function ScheduleDownload({ clientName, holdings, plan, overview, onRetry }: Props) {
  const readiness = overview ? planReadiness(overview) : 'loading';
  const make =
    readiness === 'ready' && plan && overview
      ? async () => {
          const schedule = buildSchedule({ clientName, now: new Date(), overview, holdings, plan });
          const { buildSchedulePdf } = await import('./schedulePdf');
          return { doc: await buildSchedulePdf(schedule), fileName: schedule.fileName };
        }
      : null;
  return (
    <DownloadPdfButton
      label="Download schedule"
      busyLabel="Preparing your schedule"
      noun="Your schedule"
      make={make}
      failed={readiness === 'failed'}
      onRetry={onRetry}
    />
  );
}
