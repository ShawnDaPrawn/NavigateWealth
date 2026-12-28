/**
 * "Download my report" on Home: the client report as at the moment the
 * client asks for it. On the click it fetches the funds the policies hold
 * from the fund library, then loads the PDF code. If the library cannot be
 * reached the report is still made, and says so.
 */
import type { Fund } from '@/shared/funds/fund';
import { fundsApi } from '@/utils/funds/fundsApi';
import type { ProductHolding } from '../../pages/portfolio/api';
import { DownloadPdfButton } from '../DownloadPdfButton';
import { planReadiness } from '@/shared/client-overview/planReadiness';
import type { HomePlan } from '../home/homePlan';
import { heldFundIds } from './reportFunds';
import { buildReport, type OverviewForReport, type ReportInput } from './reportModel';

/** The funds by id; null when the library could not be reached. */
async function fetchFunds(ids: string[]): Promise<ReadonlyMap<string, Fund> | null> {
  if (ids.length === 0) return new Map();
  try {
    const { funds } = await fundsApi.byIds(ids);
    return new Map(funds.map((fund) => [fund.id, fund]));
  } catch {
    return null;
  }
}

interface Props {
  clientName: string;
  holdings: ProductHolding[];
  plan: HomePlan;
  overview: OverviewForReport;
  adviser?: string;
  waiting?: ReportInput['waiting'];
  policyExpenses?: ReportInput['policyExpenses'];
  /** False until the holdings have loaded, so the report is never made without them. */
  ready: boolean;
}

export function ReportDownload({
  clientName,
  holdings,
  plan,
  overview,
  adviser,
  waiting,
  policyExpenses,
  ready,
}: Props) {
  // The needs analyses load apart from the holdings; both must be in.
  const readiness = planReadiness(overview);
  const make =
    ready && readiness === 'ready'
      ? async () => {
          const funds = await fetchFunds(heldFundIds(overview));
          const report = buildReport({
            clientName,
            now: new Date(),
            overview,
            holdings,
            plan,
            adviser,
            funds,
            waiting,
            policyExpenses,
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
