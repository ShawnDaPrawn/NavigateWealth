/**
 * Scheduled campaigns: sent once, when due, to the clients of the day.
 * Scheduling used to save a draft that nothing ever sent.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const sendMessage = vi.hoisted(() => vi.fn());
const getAllClients = vi.hoisted(() => vi.fn());
vi.mock('../communication-messaging.ts', () => ({ sendMessage, getAllClients }));
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(),
  createEmailTemplate: vi.fn(),
  getFooterSettings: vi.fn(),
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: vi.fn() }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { kvStore } = await import('./helpers/contract-harness.ts');
const { createCampaign, sendCampaign } = await import('../communication-campaigns.ts');
const { cancelScheduledCampaign, processScheduledCampaigns } =
  await import('../communication-scheduler.ts');

type Row = {
  id: string;
  status: string;
  failureReason?: string;
  scheduling: { startDate: string; occurrence?: number };
};
const PREFIX = 'communication:campaigns:';
const rows = () => [...kvStore.values()] as Row[];
const row = (id: string) => kvStore.get(`${PREFIX}${id}`) as Row;

const DUE = '2099-01-31T06:00:00.000Z';
const AT_DUE = new Date('2099-01-31T06:00:30.000Z');

const schedule = (over: Record<string, unknown> = {}, scheduling: Record<string, unknown> = {}) =>
  createCampaign('admin-1', {
    subject: 'Year end',
    bodyHtml: '<p>Hi</p>',
    recipientType: 'multiple',
    selectedRecipients: [
      { id: 'c1', email: 'one@example.com' },
      { id: 'c2', email: 'two@example.com' },
    ],
    scheduling: { type: 'scheduled', startDate: DUE, ...scheduling },
    ...over,
  });

beforeEach(() => {
  kvStore.clear();
  sendMessage.mockReset().mockResolvedValue({ status: 'completed' });
  getAllClients.mockReset().mockResolvedValue([
    { id: 'c1', email: 'one@example.com', firstName: 'One', lastName: 'A' },
    { id: 'c2', email: 'two@example.com', firstName: 'Two', lastName: 'B' },
  ]);
});

describe('a scheduled message', () => {
  it('waits until it is due, then goes out once', async () => {
    const { id } = await schedule();
    expect(row(id).status).toBe('scheduled');

    await processScheduledCampaigns(new Date('2099-01-31T05:59:59Z'));
    expect(sendMessage).not.toHaveBeenCalled();

    expect(await processScheduledCampaigns(AT_DUE)).toMatchObject({ campaignId: id, sent: 2 });
    expect(sendMessage.mock.calls.map(([sender]) => sender)).toEqual(['admin-1', 'admin-1']);
    expect(row(id).status).toBe('completed');

    await processScheduledCampaigns(AT_DUE);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(1);
  });

  it('is sent once when two calls overlap', async () => {
    await schedule();
    await Promise.all([processScheduledCampaigns(AT_DUE), processScheduledCampaigns(AT_DUE)]);
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });

  it('goes one message per call, the longest waiting first', async () => {
    const late = await schedule({}, { startDate: '2099-01-31T06:00:10.000Z' });
    const early = await schedule();
    expect(await processScheduledCampaigns(AT_DUE)).toMatchObject({
      campaignId: early.id,
      remaining: 1,
    });
    expect(row(late.id).status).toBe('scheduled');
  });

  it('uses the clients as they are on the day', async () => {
    await schedule();
    // c2 closed the account; c1 changed address.
    getAllClients.mockResolvedValue([
      { id: 'c1', email: 'new@example.com', firstName: 'One', lastName: 'A' },
    ]);
    await processScheduledCampaigns(AT_DUE);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][1]).toMatchObject({ recipientEmail: 'new@example.com' });
  });

  // Groups used to go to the addresses stored when the message was scheduled.
  it('uses the clients as they are on the day for a group too', async () => {
    kvStore.set('communication:groups:g1', { id: 'g1', name: 'G', clientIds: ['c1', 'c2'] });
    await schedule({ recipientType: 'group', selectedGroups: [{ id: 'g1', name: 'G' }] });
    getAllClients.mockResolvedValue([
      { id: 'c1', email: 'new@example.com', firstName: 'One', lastName: 'A' },
    ]);
    await processScheduledCampaigns(AT_DUE);
    expect(sendMessage.mock.calls.map(([, m]) => m.recipientEmail)).toEqual(['new@example.com']);
  });

  it('stays scheduled when the client list cannot be read', async () => {
    const { id } = await schedule();
    getAllClients.mockRejectedValueOnce(new Error('down'));
    await expect(processScheduledCampaigns(AT_DUE)).rejects.toThrow('down');
    expect(row(id).status).toBe('scheduled');
  });

  it('says why when nobody is left to send to', async () => {
    const { id } = await schedule();
    getAllClients.mockResolvedValue([]);
    await processScheduledCampaigns(AT_DUE);
    expect(row(id)).toMatchObject({
      status: 'failed',
      failureReason: 'No recipients found for campaign',
    });
  });

  it('is refused when its time has passed', async () => {
    await expect(schedule({}, { startDate: '2020-01-01T00:00:00Z' })).rejects.toThrow(
      'Choose a time that has not passed yet.',
    );
    expect(rows()).toHaveLength(0);
  });

  it('counts a client in two groups once when it checks the attachments', async () => {
    const group = (id: string, prefix: string) => {
      const clientIds = Array.from({ length: 15 }, (_, i) => `${prefix}${i}`);
      kvStore.set(`communication:groups:${id}`, { id, name: id, type: 'custom', clientIds });
      return { id, name: id, type: 'custom', clientCount: 15 };
    };
    const [a, b, c] = [group('g1', 'x'), group('g2', 'x'), group('g3', 'y')];
    const file = { id: 'f', name: 'a.pdf', path: 'a.pdf', bucket: 'b', type: 'application/pdf' };
    const send = (selectedGroups: Array<typeof a>) =>
      schedule({
        recipientType: 'group',
        selectedRecipients: [],
        selectedGroups,
        attachments: [{ ...file, size: 10 * 1024 * 1024 }],
      });
    // 15 clients, 150 MB in all; then 30 clients, 300 MB.
    expect((await send([a, b])).status).toBe('scheduled');
    await expect(send([a, c])).rejects.toThrow('too large for 30 recipients');
  });

  it('cannot be sent through the send-now route', async () => {
    const { id } = await schedule();
    await expect(sendCampaign(id, 'admin-1')).rejects.toThrow('scheduled');
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

describe('cancelling', () => {
  it('stops the message', async () => {
    const { id } = await schedule();
    await cancelScheduledCampaign(id);
    await processScheduledCampaigns(AT_DUE);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(row(id).status).toBe('cancelled');
  });

  it('says so when it is too late', async () => {
    const { id } = await schedule();
    await processScheduledCampaigns(AT_DUE);
    await expect(cancelScheduledCampaign(id)).rejects.toThrow('was not cancelled');
    expect(row(id).status).toBe('completed');
  });
});

describe('a repeating message', () => {
  const monthly = { isRecurring: true, recurringFrequency: 'monthly', endCondition: 'never' };

  it('files the next one, with its own record, until the last', async () => {
    const { id } = await schedule(
      {},
      { ...monthly, endCondition: 'after_occurrences', endOccurrences: 2 },
    );
    await processScheduledCampaigns(AT_DUE);
    const next = row(`${id}-r1`);
    expect(next).toMatchObject({
      status: 'scheduled',
      scheduling: { startDate: '2099-02-28T06:00:00.000Z', occurrence: 2 },
    });
    expect(next).not.toHaveProperty('stats');

    await processScheduledCampaigns(new Date('2099-02-28T06:00:30Z'));
    expect(sendMessage).toHaveBeenCalledTimes(4);
    expect(rows().map((r) => r.status)).toEqual(['completed', 'completed']);
  });

  it('ends when the waiting repeat is cancelled', async () => {
    const { id } = await schedule({}, monthly);
    await processScheduledCampaigns(AT_DUE);
    await cancelScheduledCampaign(`${id}-r1`);
    await processScheduledCampaigns(new Date('2099-12-31T00:00:00Z'));
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(2);
  });

  it('carries on after a send that died, without sending that one again', async () => {
    const { id } = await schedule({}, monthly);
    const dead = { ...row(id), status: 'sending', sendStartedAt: AT_DUE.toISOString() };
    kvStore.set(`${PREFIX}${id}`, dead);

    await processScheduledCampaigns(new Date('2099-01-31T06:10:00Z'));
    expect(row(id).status).toBe('sending');

    await processScheduledCampaigns(new Date('2099-01-31T06:20:00Z'));
    expect(row(id).status).toBe('failed');
    expect(row(`${id}-r1`).status).toBe('scheduled');
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
