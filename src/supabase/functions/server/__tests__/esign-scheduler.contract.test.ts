/**
 * The timers behind e-signatures: which job runs when, and that one failing
 * job stops neither the others nor its own next turn.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jobs = vi.hoisted(() => ({
  expiry: vi.fn(),
  digest: vi.fn(),
  reminders: vi.fn(),
  webhooks: vi.fn(),
  recoveryBin: vi.fn(),
  stuck: vi.fn(),
  probe: vi.fn(),
  completion: vi.fn(),
  retention: vi.fn(),
}));
type Job = keyof typeof jobs;
vi.mock('../esign-expiry-service.ts', () => ({ runExpirySweep: jobs.expiry }));
vi.mock('../esign-notification-prefs.ts', () => ({ flushDigests: jobs.digest }));
vi.mock('../esign-reminder-service.ts', () => ({ runReminderSweep: jobs.reminders }));
vi.mock('../webhook-service.ts', () => ({ flushWebhookOutbox: jobs.webhooks }));
vi.mock('../esign-recovery-bin.ts', () => ({ purgeExpiredDeletedEnvelopes: jobs.recoveryBin }));
vi.mock('../esign-stuck-alert-service.ts', () => ({ runStuckAlertSweep: jobs.stuck }));
vi.mock('../esign-synthetic-probe.ts', () => ({ runSyntheticProbe: jobs.probe }));
vi.mock('../esign-retention-service.ts', () => ({ runRetentionSweep: jobs.retention }));
vi.mock('../esign-completion-queue.ts', () => ({ drainCompletionQueue: jobs.completion }));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const everyJob = Object.keys(jobs) as Job[];
const runs = () => Object.fromEntries(everyJob.map((job) => [job, jobs[job].mock.calls.length]));

/** A job that has something to report, as after a busy hour. */
const busy = {
  expiredCount: 1,
  skippedCount: 0,
  errors: [],
  durationMs: 1,
  usersNotified: 1,
  entriesSent: 1,
  scannedCount: 1,
  remindersSent: 1,
  attempted: 1,
  delivered: 1,
  purgedCount: 1,
  scanned: 1,
  alerted: 1,
  ok: true,
  latencyMs: 1,
  processed: 1,
  failed: 0,
  purged: 1,
};

async function start() {
  vi.resetModules();
  const { startExpirySweepScheduler } = await import('../esign-scheduler.ts');
  startExpirySweepScheduler();
  return startExpirySweepScheduler;
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const job of everyJob) jobs[job].mockReset().mockResolvedValue(busy);
});
afterEach(() => vi.useRealTimers());

describe('the e-signature timers', () => {
  it('leave a starting server alone, except for finished documents that wait for their copy', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(59 * SECOND);
    expect(runs()).toEqual({
      ...Object.fromEntries(everyJob.map((job) => [job, 0])),
      completion: 3,
    });
  });

  it('run every job once within the first two minutes', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(runs()).toMatchObject({
      expiry: 1,
      digest: 1,
      reminders: 1,
      recoveryBin: 1,
      stuck: 1,
      probe: 1,
      retention: 1,
    });
    // For real, not as a trial run.
    expect(jobs.expiry).toHaveBeenCalledWith(false);
    expect(jobs.reminders).toHaveBeenCalledWith(false);
  });

  it('then keep to their own rhythm for as long as the server lives', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(runs()).toEqual({
      expiry: 1 + 4,
      digest: 1 + 1,
      reminders: 1 + 24,
      webhooks: 24 * 60,
      recoveryBin: 1 + 1,
      stuck: 1 + 4,
      probe: 1 + 24,
      completion: 24 * 60 * 4,
      retention: 1 + 1,
    });
  });

  it('are set once, however often the server asks', async () => {
    const again = await start();
    again();
    again();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(runs()).toMatchObject({ expiry: 1, reminders: 1, webhooks: 2 });
  });

  it('go on when every job fails, the one that failed included', async () => {
    for (const job of everyJob) jobs[job].mockRejectedValue(new Error('Storage is unavailable'));
    await start();
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(runs()).toMatchObject({ expiry: 5, digest: 2, reminders: 25, stuck: 5, retention: 2 });
  });
});
