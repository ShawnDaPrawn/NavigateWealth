/**
 * Compliance records that belong together are stored together, each report has
 * a number of its own, and a day is the day in South Africa. The services run
 * against the in-memory KV.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { emptyAdverseMedia } from '../../../../shared/compliance/adverseMedia.ts';
import { approveDraft, getConfigState, saveMeta } from '../compliance-config-service.ts';
import { addFileReview, listEntries, listFileReviews } from '../compliance-registers-service.ts';
import {
  approve,
  createReport,
  finalise,
  runScreening,
  saveAdverseMedia,
  updateDraft,
} from '../compliance-reports-service.ts';
import { replaceListFromFile } from '../compliance-screening-service.ts';
import { mset } from '../kv_store.tsx';
import { kvStore } from './helpers/contract-harness.ts';

const actor = { id: 'ki', name: 'Key Individual' };
const start = (subjectId = 'one') =>
  createReport(
    { subjectId, subjectKind: 'individual', subjectName: 'Test Client', reason: 'Review' },
    actor,
  );
const profileKey = 'user_profile:one:personal_info';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // Half past one in the morning of 17 November in South Africa.
  vi.setSystemTime(new Date('2026-11-16T23:30:00Z'));
  kvStore.clear();
  await getConfigState();
});
afterEach(() => vi.useRealTimers());

describe('report numbers', () => {
  it('are never given out twice, also when two reports start at the same moment', async () => {
    await approveDraft('First version', actor);
    await saveMeta({ reportSequence: { 2026: 27 } });
    const pair = await Promise.all([start('one'), start('two')]);
    expect(pair.map((r) => r.number).sort()).toEqual(['RR-2026-0028', 'RR-2026-0029']);

    // Settings saved from an older copy must not take the count back.
    await saveMeta({ reportSequence: { 2026: 27 } });
    expect((await start('three')).number).toBe('RR-2026-0030');
  });

  it('start again with the South African year', async () => {
    await approveDraft('First version', actor);
    vi.setSystemTime(new Date('2026-12-31T22:30:00Z'));
    expect((await start()).number).toBe('RR-2027-0001');
  });
});

it('keeps a file review and the breach it found together, also after a failed save', async () => {
  const input = {
    adviser: 'Example',
    period: 'Nov 2026',
    checks: ['Advice'],
    files: [{ client: 'Example', failed: [0], note: 'Late' }],
  };
  vi.mocked(mset).mockRejectedValueOnce(new Error('storage unavailable'));
  await expect(addFileReview(input, actor)).rejects.toThrow('storage unavailable');
  expect(await listFileReviews()).toEqual([]);

  await addFileReview(input, actor);
  expect(await listFileReviews()).toHaveLength(1);
  const breaches = await listEntries('breaches');
  expect(breaches.map((b) => b.values.found)).toEqual(['2026-11-17']);
});

describe('signing off', () => {
  it('can be done again after a failed save, and dates everything by the day in South Africa', async () => {
    const before = { complianceReview: { riskRating: 'high' } };
    kvStore.set(profileKey, before);
    const config = await approveDraft('First version', actor);
    await replaceListFromFile(
      'fic-tfs',
      { text: 'Name\nSomebody Else\n', name: 'list.csv' },
      '2026-11-15',
      actor,
    );
    const { id } = await start();
    const answers = Object.fromEntries(
      config.frameworks.individual.factors.flatMap((f) => f.questions.map((q) => [q.id, 0])),
    );
    await updateDraft(
      id,
      {
        answers,
        identity: {
          method: 'manual',
          idType: 'sa-id',
          idNumber: '8001015009087',
          documentSeen: 'Smart ID card, original',
          photoCompared: true,
          namesMatch: true,
        },
        relationship: {
          purpose: 'Retirement savings',
          sourceOfFunds: 'Salary or wages',
          sourceOfWealth: 'Earnings from employment',
        },
      },
      actor,
    );
    await runScreening(id, { name: 'Test Client', dob: '1980-01-01' }, actor);
    await saveAdverseMedia(
      id,
      { ...emptyAdverseMedia(), status: 'skipped', skipReason: 'Not required for this rating' },
      actor,
      'Skipped',
    );

    vi.mocked(mset).mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(finalise(id, actor)).rejects.toThrow('storage unavailable');
    expect(kvStore.get(profileKey)).toEqual(before);
    expect(kvStore.get(`compliance:report:${id}`)).toMatchObject({ status: 'draft' });
    expect(kvStore.has('compliance:subject:one')).toBe(false);

    expect(await finalise(id, actor)).toMatchObject({
      status: 'finalised',
      nextReviewOn: '2029-11-17',
    });
    expect(kvStore.get(profileKey)).toMatchObject({
      complianceReview: {
        riskRating: 'low',
        riskRatedAt: '2026-11-17',
        sanctionsScreenedAt: '2026-11-17',
        nextKycReviewDate: '2029-11-17',
      },
    });
    expect(kvStore.get('compliance:subject:one')).toMatchObject({
      purpose: 'Retirement savings',
      requirements: { purpose: { recordedAt: '2026-11-17' } },
    });
    const [row] = await listEntries('due-diligence');
    expect(row.values.identity).toContain('17 Nov 2026');
  });

  it('leaves a report waiting when its approval could not be stored in full', async () => {
    await approveDraft('First version', actor);
    kvStore.set(profileKey, { complianceReview: { riskRating: 'low' } });
    const report = await start();
    const key = `compliance:report:${report.id}`;
    kvStore.set(key, { ...report, status: 'awaiting_approval', band: 'high' });

    vi.mocked(mset).mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(approve(report.id, { note: 'Checked' }, actor)).rejects.toThrow();
    expect(kvStore.get(key)).toMatchObject({ status: 'awaiting_approval' });

    await approve(report.id, { note: 'Checked' }, actor);
    expect(kvStore.get(key)).toMatchObject({ status: 'finalised' });
    expect(kvStore.get(profileKey)).toMatchObject({ complianceReview: { riskRating: 'high' } });
  });
});
