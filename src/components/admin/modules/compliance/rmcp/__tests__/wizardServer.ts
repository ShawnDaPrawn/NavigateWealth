/**
 * A stand-in for the report API that keeps one report in memory, so the wizard
 * can be driven the way the dispatcher drives it: through the report query.
 */
import { vi } from 'vitest';
import {
  emptyAdverseMedia,
  emptySubjectRecord,
  entityCheckOf,
  relationshipOf,
  type RiskReport,
  type SubjectRecord,
} from '../../../../../../shared/compliance';
import { complianceApi, type RmcpState } from '../../api';
import { liveConfig } from './reportFixtures';

export const server: { report: RiskReport; rmcp: RmcpState; record: SubjectRecord | null } = {
  report: undefined as unknown as RiskReport,
  rmcp: { live: liveConfig(), draft: null, versions: [] },
  /** The person's standing record. Null means an empty one. */
  record: null,
};

/** The mocked API: every call changes `server.report` the way the real one would. */
export function installServer(report: RiskReport, rmcp?: RmcpState) {
  const api = vi.mocked(complianceApi);
  server.report = report;
  server.rmcp = rmcp ?? { live: liveConfig(), draft: null, versions: [] };
  const set = (next: RiskReport) => {
    server.report = next;
    return Promise.resolve(next);
  };
  server.record = null;
  api.rmcp.mockImplementation(() => Promise.resolve(server.rmcp));
  api.subject?.mockImplementation((id, kind) =>
    Promise.resolve({ record: server.record ?? emptySubjectRecord(id, kind), reports: [] }),
  );
  api.report.mockImplementation(() => Promise.resolve(server.report));
  api.updateReport.mockImplementation((_id, patch) => {
    const r = server.report;
    const identity = { ...r.identity, ...patch.identity };
    if (identity.method === 'manual' && r.identity.method !== 'manual') {
      identity.verifiedBy = 'Shawn Francisco';
      identity.verifiedAt = '2026-11-29T10:14:00.000Z';
    }
    return set({
      ...r,
      ...(patch.step != null ? { step: patch.step } : {}),
      ...(patch.manualBand != null ? { manualBand: patch.manualBand } : {}),
      ...(patch.note != null ? { note: patch.note } : {}),
      answers: { ...r.answers, ...patch.answers },
      prefilled: r.prefilled.filter((id) => !(id in (patch.answers ?? {}))),
      identity,
      ...(patch.relationship
        ? { relationship: { ...relationshipOf(r), ...patch.relationship } }
        : {}),
      ...(patch.entity
        ? {
            entity: {
              ...entityCheckOf(r),
              ...patch.entity,
              ...(patch.entity.confirmed
                ? { confirmedBy: 'Shawn Francisco', confirmedAt: '2026-11-29T10:15:00.000Z' }
                : patch.entity.confirmed === false
                  ? { confirmedBy: '', confirmedAt: '' }
                  : {}),
            },
          }
        : {}),
    });
  });
  api.screen.mockImplementation(() =>
    set({
      ...server.report,
      screening: {
        ranAt: '2026-11-29T10:18:00.000Z',
        ranBy: 'Shawn Francisco',
        lists: [],
        hits: [],
      },
    }).then((next) => ({ report: next, emptyLists: [] })),
  );
  api.decideHit.mockImplementation((_id, hitId, decision, reason) => {
    const r = server.report;
    const hits = (r.screening?.hits ?? []).map((h) =>
      h.id === hitId
        ? {
            ...h,
            decision,
            reason,
            decidedBy: decision === 'open' ? '' : 'Shawn Francisco',
            decidedAt: decision === 'open' ? '' : '2026-11-27T09:00:00.000Z',
          }
        : h,
    );
    const stopped = hits.some((h) => h.listType === 'sanctions' && h.decision === 'confirmed');
    return set({
      ...r,
      status: stopped ? 'stopped' : r.status,
      screening: r.screening ? { ...r.screening, hits } : null,
    });
  });
  api.reopenHit.mockImplementation((_id, hitId) => {
    const r = server.report;
    return set({
      ...r,
      status: 'draft',
      screening: r.screening
        ? {
            ...r.screening,
            hits: r.screening.hits.map((h) =>
              h.id === hitId ? { ...h, decision: 'open', reason: '', decidedBy: '' } : h,
            ),
          }
        : null,
    });
  });
  api.adverseMedia.mockImplementation((_id, input) => {
    const r = server.report;
    const blank = {
      ...emptyAdverseMedia(),
      ranAt: '2026-11-29T10:21:00.000Z',
      ranBy: 'Shawn Francisco',
    };
    if (input.action === 'skip') {
      return set({ ...r, adverseMedia: { ...blank, status: 'skipped', skipReason: input.reason } });
    }
    if (input.action === 'manual') {
      return set({
        ...r,
        adverseMedia: { ...blank, status: 'done', skipReason: 'Searched by hand: ' + input.reason },
      });
    }
    if (input.action === 'reset') return set({ ...r, adverseMedia: emptyAdverseMedia() });
    return set({ ...r, adverseMedia: { ...blank, status: 'done' } });
  });
  api.decideFinding.mockImplementation((_id, findingId, decision) => {
    const r = server.report;
    return set({
      ...r,
      adverseMedia: {
        ...r.adverseMedia,
        findings: r.adverseMedia.findings.map((f) =>
          f.id === findingId ? { ...f, decision, decidedBy: decision ? 'Shawn Francisco' : '' } : f,
        ),
      },
    });
  });
  api.finalise.mockImplementation(() =>
    set({ ...server.report, status: 'finalised', nextReviewOn: '2029-11-29' }),
  );
  return api;
}
