import type { RiskReport, SubjectRecord } from '../../../shared/compliance/riskReport.ts';
/** Shared by the overview and the digest. Ended relationships are no longer reviewed. */
export function activeRatings(
  reports: readonly RiskReport[],
  subjects: readonly SubjectRecord[],
): RiskReport[] {
  const ended = new Set(subjects.filter((s) => s.endedAt).map((s) => s.subjectId));
  const latest = new Map<string, RiskReport>();
  for (const r of reports) {
    if (r.status !== 'finalised' || ended.has(r.subjectId)) continue;
    const seen = latest.get(r.subjectId);
    if (!seen || (r.finalisedAt || '') > (seen.finalisedAt || '')) latest.set(r.subjectId, r);
  }
  return [...latest.values()];
}
