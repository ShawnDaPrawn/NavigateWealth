import { useReport } from '../../hooks';
import type { CompliancePages } from '../../pages';
import { ReportWizard } from '../ReportWizard';

/** The wizard fed from the report query, like the RMCP tab feeds it. */
export function WizardHarness({ pages }: { pages: CompliancePages }) {
  const report = useReport('r1');
  if (!report.data) return null;
  // The tab swaps to the finished record once a report is no longer a draft or stopped.
  if (report.data.status === 'finalised' || report.data.status === 'awaiting_approval') {
    return <p>Finished report {report.data.number}</p>;
  }
  return <ReportWizard report={report.data} pages={pages} />;
}
