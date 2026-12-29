/**
 * An adverse media search that a person did by hand. The report used to print
 * "Nothing adverse found" for every one of them, whatever the person had typed:
 * a search that turned up a fraud case was signed off as a clear one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin', 'super_admin'], 'ADMIN_REQUIRED') };
});
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: {
    isSuperAdmin: () => true,
    hasCapability: async () => true,
    getPermissions: async () => ({ modules: {} }),
  },
}));

import type { RiskReport } from '../../../../shared/compliance/riskReport.ts';
import { currentRating, mediaOutcome } from '../../../../shared/compliance/index.ts';
import { defaultRmcpConfig } from '../../../../shared/compliance/rmcpDefaults.ts';
import { kvStore, request } from './helpers/contract-harness.ts';
import app from '../compliance-routes.ts';

const framework = defaultRmcpConfig().frameworks.individual;

async function media(input: Record<string, unknown>): Promise<RiskReport> {
  const res = await request(app, '/reports/r1/adverse-media', { method: 'POST', body: input });
  const answer = (await res.json()) as { report: RiskReport };
  expect(res.status, JSON.stringify(answer)).toBe(200);
  return answer.report;
}

const lastEvent = (r: RiskReport) => [...r.history].sort((a, b) => a.at.localeCompare(b.at)).at(-1);

beforeEach(() => {
  kvStore.clear();
  kvStore.set('compliance:report:r1', {
    id: 'r1',
    number: 'RR-2026-0001',
    subjectId: 'c1',
    subjectKind: 'individual',
    subjectName: 'Thandi Nkosi',
    status: 'draft',
    answers: {},
    adverseMedia: {
      status: 'not_run',
      skipReason: '',
      ranAt: '',
      ranBy: '',
      findings: [],
      error: '',
    },
    screening: null,
    manualBand: '',
    history: [],
  });
});

describe('an adverse media search done by hand', () => {
  it('that found something is a relevant result: the rating is High', async () => {
    const report = await media({
      action: 'manual',
      outcome: 'relevant',
      reason: 'News24: convicted of fraud in 2024',
    });
    expect(report.adverseMedia).toMatchObject({
      status: 'done',
      skipReason: 'Searched by hand: News24: convicted of fraud in 2024',
      outcome: 'relevant',
    });
    expect(report.adverseMedia.findings).toHaveLength(1);
    expect(report.adverseMedia.findings[0]).toMatchObject({
      title: 'Found in a search by hand',
      summary: 'News24: convicted of fraud in 2024',
      aiView: 'by_hand',
      decision: 'relevant',
      decidedBy: report.adverseMedia.ranBy,
    });
    expect(report.adverseMedia.ranBy).not.toBe('');
    expect(mediaOutcome(report.adverseMedia)).toBe('relevant');
    expect(currentRating(report, framework).band).toBe('high');
    expect(lastEvent(report)?.what).toBe(
      'Adverse media searched by hand, something relevant found: News24: convicted of fraud in 2024',
    );

    // A decision that can be changed, like one on a result the AI returned.
    const id = report.adverseMedia.findings[0]!.id;
    const res = await request(app, `/reports/r1/findings/${id}`, {
      method: 'POST',
      body: { decision: 'dismissed' },
    });
    const changed = ((await res.json()) as { report: RiskReport }).report;
    expect(mediaOutcome(changed.adverseMedia)).toBe('clear');
  });

  it('that found nothing is recorded as such', async () => {
    const report = await media({ action: 'manual', outcome: 'clear', reason: 'Google, News24' });
    expect(report.adverseMedia).toMatchObject({ outcome: 'clear', findings: [] });
    expect(mediaOutcome(report.adverseMedia)).toBe('clear');
    expect(lastEvent(report)?.what).toBe(
      'Adverse media searched by hand, nothing adverse found: Google, News24',
    );
  });

  it('from a page opened before the question was asked keeps the words and claims nothing', async () => {
    const report = await media({ action: 'manual', reason: 'Google, News24' });
    expect(report.adverseMedia.skipReason).toBe('Searched by hand: Google, News24');
    expect(mediaOutcome(report.adverseMedia)).toBe('not_said');
    expect(lastEvent(report)?.what).toBe('Adverse media searched by hand: Google, News24');
  });

  it('is no use of the AI: it is recorded when the limit on that is reached', async () => {
    // Nothing answers for the limit here, and then the AI is refused.
    const run = await request(app, '/reports/r1/adverse-media', {
      method: 'POST',
      body: { action: 'run', subject: { name: 'Thandi Nkosi' } },
    });
    expect(run.status).toBe(429);
    expect((await run.json()) as unknown).toMatchObject({ code: 'AI_USAGE_LIMIT' });
    expect((await media({ action: 'manual', outcome: 'clear', reason: 'Google' })).id).toBe('r1');
    expect((await media({ action: 'skip', reason: 'Checked last month' })).id).toBe('r1');
    expect((await media({ action: 'reset' })).id).toBe('r1');
  });

  it('needs its words, and can be taken back', async () => {
    const res = await request(app, '/reports/r1/adverse-media', {
      method: 'POST',
      body: { action: 'manual', outcome: 'clear', reason: '  ' },
    });
    expect(res.status).toBe(400);
    await media({ action: 'manual', outcome: 'clear', reason: 'Google' });
    expect((await media({ action: 'reset' })).adverseMedia).toEqual({
      status: 'not_run',
      skipReason: '',
      ranAt: '',
      ranBy: '',
      findings: [],
      error: '',
    });
    const skipped = await media({ action: 'skip', reason: 'Checked last month' });
    expect(skipped.adverseMedia).toMatchObject({
      status: 'skipped',
      skipReason: 'Checked last month',
      findings: [],
    });
    expect(skipped.adverseMedia.outcome).toBeUndefined();
  });
});
