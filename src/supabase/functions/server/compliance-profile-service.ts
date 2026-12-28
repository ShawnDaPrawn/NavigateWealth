/**
 * What a risk report or a sanctions decision puts on the client's own profile
 * (`complianceReview`, the seam `clientCompliance.ts` describes).
 */
import { saDate, saToday } from '../../../shared/compliance/calendar.ts';
import {
  COMPLIANCE_REVIEW_PROFILE_KEY,
  normalizeComplianceReview,
  type ComplianceReview,
} from '../../../shared/compliance/clientComplianceReview.ts';
import { sanctionsChecked, type RiskReport } from '../../../shared/compliance/riskReport.ts';
import {
  clientProfileId,
  clientProfiles,
  type ClientProfileRecord,
} from './repositories/client-adviser-repository.ts';

/**
 * The client's profile with the outcome of a report on it, where the client
 * drawer's Compliance tab and the rest of the app read it. Null when there is
 * no profile to change: reports on staff stay in Compliance.
 */
export async function profileWithRating(report: RiskReport): Promise<ClientProfileRecord | null> {
  if (report.subjectKind !== 'individual' || !report.band) return null;
  const profile = await clientProfiles.get(clientProfileId(report.subjectId));
  if (!profile) return null;
  const current = normalizeComplianceReview(profile[COMPLIANCE_REVIEW_PROFILE_KEY]);
  const on = saDate(report.approvedAt || report.finalisedAt);
  const review: ComplianceReview = {
    ...current,
    riskRating: report.band,
    riskRatingReason: `Risk report ${report.number}, score ${report.score} under RMCP version ${report.rmcpVersion}`,
    riskRatedAt: on,
    // Never record a clearance that no populated sanctions list stands behind.
    ...(sanctionsChecked(report)
      ? {
          sanctionsResult: 'clear' as const,
          sanctionsScreenedAt: saDate(report.screening?.ranAt ?? ''),
          sanctionsReference: report.number,
        }
      : {}),
    lastKycReviewDate: on,
    nextKycReviewDate: report.nextReviewOn,
  };
  return { ...profile, [COMPLIANCE_REVIEW_PROFILE_KEY]: review };
}

/** A stop that was reopened: take the "confirmed match" this report put on the profile back off. */
export async function clearSanctionsMatch(report: RiskReport): Promise<void> {
  if (report.subjectKind !== 'individual') return;
  const key = clientProfileId(report.subjectId);
  const profile = await clientProfiles.get(key);
  if (!profile) return;
  const current = normalizeComplianceReview(profile[COMPLIANCE_REVIEW_PROFILE_KEY]);
  if (current.sanctionsResult !== 'confirmed-match' || current.sanctionsReference !== report.number)
    return;
  await clientProfiles.put(key, {
    ...profile,
    [COMPLIANCE_REVIEW_PROFILE_KEY]: {
      ...current,
      sanctionsResult: '',
      sanctionsScreenedAt: '',
      sanctionsReference: '',
    } satisfies ComplianceReview,
  });
}

/**
 * Put a confirmed sanctions match on a client's profile. Used when a report
 * stops and when a match found by re-screening is confirmed.
 */
export async function markSanctionsMatch(
  report: Pick<RiskReport, 'subjectKind' | 'subjectId' | 'number'>,
): Promise<void> {
  if (report.subjectKind !== 'individual') return;
  const key = clientProfileId(report.subjectId);
  const profile = await clientProfiles.get(key);
  if (!profile) return;
  const current = normalizeComplianceReview(profile[COMPLIANCE_REVIEW_PROFILE_KEY]);
  await clientProfiles.put(key, {
    ...profile,
    [COMPLIANCE_REVIEW_PROFILE_KEY]: {
      ...current,
      sanctionsResult: 'confirmed-match',
      sanctionsScreenedAt: saToday(),
      sanctionsReference: report.number,
    } satisfies ComplianceReview,
  });
}
