/** Who moved the latest rating away from the one the RMCP gives, and their reason. */
import {
  RISK_BAND_LABELS,
  ratingChange,
  type RiskReport,
  type RmcpFramework,
} from '../../../../../../shared/compliance';
import { DsMeta } from '../../../../layout/page';
import { useRmcpVersion } from '../../hooks';

export function RatingChange({
  report,
  framework,
  version,
}: {
  report: RiskReport;
  /** The programme in force, and its version. */
  framework: RmcpFramework | null;
  version: string;
}) {
  // A report is read with the rules it was scored under, which may have changed since.
  const scoredUnder = report.rmcpVersion || version;
  const older = useRmcpVersion(scoredUnder === version ? null : scoredUnder);
  const rules =
    scoredUnder === version ? framework : (older.data?.frameworks[report.subjectKind] ?? null);
  const change = rules && ratingChange(report, rules);
  if (!change) return null;
  return (
    <DsMeta>
      {change.how === 'raised' ? 'Raised' : 'Lowered'} from{' '}
      {RISK_BAND_LABELS[change.from].toLowerCase()} by {change.by || 'the adviser'}
      {change.reason ? `: ${change.reason}` : '.'}
    </DsMeta>
  );
}
