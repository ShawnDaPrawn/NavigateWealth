/** Exercise real service writes against the shared in-memory KV. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { emptyAdverseMedia } from '../../../../shared/compliance/riskReport.ts';
import { approveDraft, getConfigState } from '../compliance-config-service.ts';
import {
  addEntry,
  addFileReview,
  listEntries,
  listFileReviews,
  removeEntry,
  updateEntry,
} from '../compliance-registers-service.ts';
import {
  approve,
  createReport,
  finalise,
  listReports,
  runScreening,
  saveAdverseMedia,
  sendBack,
  updateDraft,
} from '../compliance-reports-service.ts';
import { replaceListFromFile } from '../compliance-screening-service.ts';
import { registerEntries } from '../repositories/compliance-repository.ts';
import { mset } from '../kv_store.tsx';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const actor = { id: 'ki', name: 'Key Individual' };
const start = (subjectId = 'one') =>
  createReport(
    { subjectId, subjectKind: 'individual', subjectName: 'Test Client', reason: 'Review' },
    actor,
  );
const file = (reference = '') =>
  addEntry(
    'complaints',
    { reference, received: '2026-11-09', client: 'Example', status: 'Open' },
    actor,
  );

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-16T23:30:00Z'));
  kvStore.clear();
  await getConfigState();
});
afterEach(() => vi.useRealTimers());

it('opens one draft per client and reserves local year references across overlapping requests', async () => {
  vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));
  await approveDraft('Initial version', actor);
  kvStore.set('compliance:meta:meta', { reportSequence: { 2026: 27 } });
  kvStore.set('compliance:claim:subject:one', { owner: 'interrupted', expiresAt: 0 });
  const [first, second, same] = await Promise.all([start(), start('two'), start()]);
  expect(same.id).toBe(first.id);
  expect([first.number, second.number].sort()).toEqual(['RR-2027-0001', 'RR-2027-0002']);
  expect(await listReports()).toHaveLength(2);
  expect((await start('three')).number).toBe('RR-2027-0003');
});

it.each([
  [7, 12, '0013'],
  [25, 12, '0026'],
] as const)(
  'seeds the annual counter from the greater of legacy counter %i and issued %i',
  async (last, issued, next) => {
    await approveDraft('Initial version', actor);
    kvStore.set('compliance:meta:meta', { reportSequence: { 2026: last } });
    kvStore.set('compliance:report:old', { number: 'RR-2026-' + String(issued).padStart(4, '0') });
    expect((await start()).number).toBe('RR-2026-' + next);
  },
);

it('keeps complaint references unique through deletes, imports and concurrent saves', async () => {
  const first = await file();
  expect((await file()).values.reference).toBe('CP-2026-002');
  await removeEntry('complaints', first.id);
  const newest = await file();
  expect(newest.values.reference).toBe('CP-2026-003');
  await removeEntry('complaints', newest.id);
  expect((await file()).values.reference).toBe('CP-2026-004');
  await expect(file('CP-2026-004')).rejects.toMatchObject({ code: 'REFERENCE_IN_USE' });
  const imported = await file('CP-2026-019');
  await expect(
    updateEntry('complaints', imported.id, { reference: 'CP-2026-004' }),
  ).rejects.toMatchObject({ code: 'REFERENCE_IN_USE' });
  const pair = await Promise.all([file(), file()]);
  expect(pair.map((row) => row.values.reference).sort()).toEqual(['CP-2026-020', 'CP-2026-021']);
});

it.each(['delete', 'renumber'])(
  'a delayed complaint edit cannot restore a reference after %s and reuse',
  async (action) => {
    vi.useFakeTimers();
    const first = await file('Original');
    const read = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const get = registerEntries.get;
    const lookup = vi.spyOn(registerEntries, 'get').mockImplementationOnce(async (key) => {
      const entry = await get(key);
      read.resolve();
      await resume.promise;
      return entry;
    });
    try {
      const edit = updateEntry('complaints', first.id, { client: 'Edited' });
      await read.promise;
      const change =
        action === 'delete'
          ? removeEntry('complaints', first.id)
          : updateEntry('complaints', first.id, { reference: 'Changed' });
      const reuse = change.then(() => file('Original'));
      await vi.advanceTimersByTimeAsync(1);
      resume.resolve();
      await vi.runAllTimersAsync();
      const [, replacement] = await Promise.all([edit, reuse]);
      const complaints = await listEntries('complaints');
      expect(complaints.filter((entry) => entry.values.reference === 'Original')).toEqual([
        replacement,
      ]);
      expect(complaints.find((entry) => entry.id === first.id)?.values.reference).toBe(
        action === 'delete' ? undefined : 'Changed',
      );
    } finally {
      lookup.mockRestore();
    }
  },
);

it('saves a review and its breach together after a storage error and retry', async () => {
  const input = {
    adviser: 'Example',
    period: 'Nov 2026',
    checks: ['Advice'],
    files: [{ client: 'Example', failed: [0], note: 'Late' }],
  };
  vi.mocked(mset).mockRejectedValueOnce(new Error('Breach storage unavailable'));
  await expect(addFileReview(input, actor)).rejects.toThrow('Breach storage unavailable');
  expect(await listFileReviews()).toEqual([]);
  expect(await listEntries('breaches')).toEqual([]);
  await addFileReview(input, actor);
  expect(await listFileReviews()).toHaveLength(1);
  expect(await listEntries('breaches')).toHaveLength(1);
});

it.each(['approve', 'return'])(
  'only the first simultaneous decision can %s a pending report',
  async (first) => {
    await approveDraft('Initial version', actor);
    const report = await start();
    const key = 'compliance:report:' + report.id;
    const profile = 'user_profile:one:personal_info';
    kvStore.set(key, { ...report, status: 'awaiting_approval', band: 'high' });
    kvStore.set(profile, { complianceReview: { riskRating: 'low' } });
    const accept = () => approve(report.id, { note: 'Checked' }, actor);
    const revise = () => sendBack(report.id, 'More evidence', actor);
    const approved = first === 'approve';
    const [winner, loser] = await Promise.allSettled(
      approved ? [accept(), revise()] : [revise(), accept()],
    );
    expect(winner.status).toBe('fulfilled');
    expect(loser).toMatchObject({ status: 'rejected', reason: { code: 'REPORT_NOT_WAITING' } });
    expect(kvStore.get(key)).toMatchObject({ status: approved ? 'finalised' : 'draft' });
    expect(kvStore.get(profile)).toMatchObject({
      complianceReview: { riskRating: approved ? 'high' : 'low' },
    });
  },
);

it('keeps a failed sign-off editable and retries with matching South African review and verification dates', async () => {
  const key = 'user_profile:one:personal_info';
  const prior = { complianceReview: { riskRating: 'high' } };
  kvStore.set(key, prior);
  const config = await approveDraft('Initial version', actor);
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
  vi.mocked(mset).mockRejectedValueOnce(new Error('Profile storage unavailable'));
  await expect(finalise(id, actor)).rejects.toThrow('Profile storage unavailable');
  expect(kvStore.get(key)).toEqual(prior);
  expect(kvStore.get('compliance:report:' + id)).toMatchObject({ status: 'draft' });
  expect(kvStore.has('compliance:subject:one')).toBe(false);
  expect(await finalise(id, actor)).toMatchObject({
    status: 'finalised',
    nextReviewOn: '2029-11-17',
  });
  expect(kvStore.get(key)).toMatchObject({
    complianceReview: {
      riskRating: 'low',
      riskRatedAt: '2026-11-17',
      sanctionsScreenedAt: '2026-11-17',
      nextKycReviewDate: '2029-11-17',
    },
  });
  expect((await listEntries('due-diligence'))[0].values.identity).toContain('2026-11-17');
});
