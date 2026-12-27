/**
 * Keeping a risk report's answers true to what was answered.
 *
 * An answer is stored as its position in the question. When a new RMCP version
 * moves, adds or removes answers, the same position reads as another answer and
 * the rating worked out from it is wrong. So answers given under one version are
 * used under another only where the question's answers still read the same, in
 * the same order. The others are asked again.
 */

import type { RiskReport } from '../../../shared/compliance/riskReport.ts';
import type { RmcpAnswers, RmcpFramework } from '../../../shared/compliance/rmcp.ts';
import { getConfigState, getVersion } from './compliance-config-service.ts';

/** The answers of a report that mean the same thing in `current` as when they were given. */
export async function answersStillValid(
  report: RiskReport,
  current: RmcpFramework,
): Promise<RmcpAnswers> {
  const then = (await getVersion(report.rmcpVersion))?.frameworks[report.subjectKind];
  if (!then) return {};
  const labels = (fw: RmcpFramework) =>
    new Map(
      fw.factors.flatMap((f) =>
        f.questions.map((q) => [q.id, q.answers.map((a) => a.label).join('\u0000')] as const),
      ),
    );
  const [before, now] = [labels(then), labels(current)];
  return Object.fromEntries(
    Object.entries(report.answers).filter(([id]) => now.has(id) && now.get(id) === before.get(id)),
  );
}

/**
 * A draft as it stands under the live RMCP, which is what scores it. Saving the
 * draft stamps it with the live version, so an answer given since is kept.
 */
export async function draftUnderLiveVersion(draft: RiskReport): Promise<RiskReport> {
  const { live } = await getConfigState();
  if (!live || live.version === draft.rmcpVersion) return draft;
  const answers = await answersStillValid(draft, live.frameworks[draft.subjectKind]);
  return { ...draft, answers, prefilled: draft.prefilled.filter((id) => id in answers) };
}
