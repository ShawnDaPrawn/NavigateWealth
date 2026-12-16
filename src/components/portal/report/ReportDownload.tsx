/**
 * "Download my report" on Home: the client report as at the moment the
 * client asks for it. The PDF code loads only on the click.
 */
import type { ProductHolding } from '../../pages/portfolio/api';
import { DownloadPdfButton } from '../DownloadPdfButton';
import { planReadiness } from '../planReadiness';
import type { HomePlan } from '../home/homePlan';
import { buildReport, type OverviewForReport } from './reportModel';

interface Props {
  clientName: string;
  holdings: ProductHolding[];
  plan: HomePlan;
  overview: OverviewForReport;
  adviser?: string;
  /** False until the holdings have loaded, so the report is never made without them. */
  ready: boolean;
}

export function ReportDownload({ clientName, holdings, plan, overview, adviser, ready }: Props) {
  // The needs analyses load apart from the holdings; both must be in.
  const readiness = planReadiness(overview);
  const make =
    ready && readiness === 'ready'
      ? async () => {
          const report = buildReport({
            clientName,
            now: new Date(),
            overview,
            holdings,
            plan,
            adviser,
          });
          const { buildReportPdf } = await import('./reportPdf');
          return { doc: await buildReportPdf(report), fileName: report.fileName };
        }
      : null;
  return (
    <DownloadPdfButton
      label="Download my report"
      busyLabel="Preparing your report"
      noun="Your report"
      make={make}
      failed={readiness === 'failed'}
    />
  );
}
