/**
 * communication-campaigns.ts — status roll-up and history filtering
 * =================================================================
 *
 * `sendCampaign` used to end with a literal `status: 'completed'` and a `sent++`
 * that incremented whenever `sendMessage` did not THROW. Since `sendMessage`
 * deliberately swallows email failures (the portal copy is still written), a
 * campaign where the provider refused every address finished green in the
 * manager and nothing in the UI could tell an operator otherwise. These tests
 * pin the real roll-up.
 *
 * They also cover the two filters the History view needs to be useful now that
 * individual client messages share the list with campaigns: `status` and
 * `origin`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const sendMessageMock = vi.hoisted(() => vi.fn());
const getAllClientsMock = vi.hoisted(() => vi.fn(async () => []));
const sendEmailMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock('../email-service.ts', () => ({
  sendEmail: sendEmailMock,
  createEmailTemplate: vi.fn((content: string) => `<html>${content}`),
  getFooterSettings: vi.fn(async () => ({})),
}));

vi.mock('../communication-messaging.ts', () => ({
  sendMessage: sendMessageMock,
  getAllClients: getAllClientsMock,
}));

const storage = vi.hoisted(() => ({ files: new Map<string, string>(), buckets: [] as string[] }));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    storage: {
      from: (bucket: string) => {
        storage.buckets.push(bucket);
        return {
          download: async (path: string) =>
            storage.files.has(path)
              ? { data: new Blob([storage.files.get(path)!]), error: null }
              : { data: null, error: new Error('Object not found') },
          getPublicUrl: (path: string) => ({
            data: { publicUrl: `https://storage.example/${path}` },
          }),
        };
      },
    },
  }),
}));

vi.mock('../communication-service-helpers.ts', async () => {
  const actual = await vi.importActual<Record<string, unknown>>(
    '../communication-service-helpers.ts',
  );
  return {
    ...actual,
    // Real implementation reaches Supabase auth to turn a uuid into a name.
    resolveAdminDisplayNames: vi.fn(
      async (ids: string[]) => new Map(ids.map((id) => [id, `User ${id}`])),
    ),
  };
});

vi.mock('../kv_store.tsx', async () => {
  const { makeKvMock } = await import('./helpers/contract-harness.ts');
  return makeKvMock();
});

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { kvStore } = await import('./helpers/contract-harness.ts');
const { listCampaignsFiltered, sendCampaign } = await import('../communication-campaigns.ts');
const repo = await import('../communication-repo.ts');

type StoredCampaign = Awaited<ReturnType<typeof repo.getCampaignById>>;

function seedCampaign(overrides: Record<string, unknown> = {}): string {
  const id = (overrides.id as string) || 'camp-1';
  kvStore.set(`communication:campaigns:${id}`, {
    id,
    subject: 'Quarterly update',
    bodyHtml: '<p>News</p>',
    channel: 'email',
    recipientType: 'multiple',
    selectedRecipients: [
      { id: 'c1', email: 'one@example.com' },
      { id: 'c2', email: 'two@example.com' },
    ],
    status: 'draft',
    attachments: [],
    scheduling: { type: 'immediate' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'admin-1',
    ...overrides,
  });
  return id;
}

const ok = { status: 'completed' as const };

beforeEach(() => {
  kvStore.clear();
  sendMessageMock.mockReset();
  sendMessageMock.mockResolvedValue(ok);
  sendEmailMock.mockReset();
  sendEmailMock.mockResolvedValue(true);
});

describe('sendCampaign — status reflects what actually happened', () => {
  it('is completed when every recipient was delivered', async () => {
    const id = seedCampaign();
    const result = await sendCampaign(id, 'admin-1');

    expect(result.status).toBe('completed');
    expect(result.sent).toBe(2);
    expect(((await repo.getCampaignById(id)) as StoredCampaign)?.status).toBe('completed');
  });

  it('is partial when only some recipients were delivered', async () => {
    sendMessageMock
      .mockResolvedValueOnce(ok)
      .mockResolvedValueOnce({ status: 'failed', failureReason: 'network timeout' });

    const id = seedCampaign();
    const result = await sendCampaign(id, 'admin-1');

    expect(result.status).toBe('partial');
    const stored = (await repo.getCampaignById(id)) as StoredCampaign;
    expect(stored?.stats).toEqual({ sent: 1, failed: 1, total: 2 });
    expect(stored?.failureReason).toBe('network timeout');
  });

  it('is failed when nobody was delivered', async () => {
    sendMessageMock.mockResolvedValue({ status: 'failed', failureReason: 'network timeout' });

    const id = seedCampaign();
    const result = await sendCampaign(id, 'admin-1');

    expect(result.status).toBe('failed');
    expect(result.success).toBe(false);
    expect(result.sent).toBe(0);
  });

  it('is rejected when every recipient was refused terminally', async () => {
    sendMessageMock.mockResolvedValue({ status: 'rejected', failureReason: 'invalid address' });

    const id = seedCampaign();
    expect((await sendCampaign(id, 'admin-1')).status).toBe('rejected');
  });

  it('passes its own id down so fan-out is not mistaken for individual messages', async () => {
    const id = seedCampaign();
    await sendCampaign(id, 'admin-1');

    expect(sendMessageMock).toHaveBeenCalledWith(
      'admin-1',
      expect.objectContaining({ campaignId: id }),
    );
  });

  it('refuses to re-send a recorded individual message', async () => {
    // Direct sends are filed as campaign rows so the manager can see them.
    // Treating one as a draft would silently mail the client a second time.
    const id = seedCampaign({ id: 'direct-1', origin: 'direct', status: 'completed' });
    await expect(sendCampaign(id, 'admin-1')).rejects.toThrow(/already been sent/i);
    expect(sendMessageMock).not.toHaveBeenCalled();
  });
});

describe('sendCampaign — attachments', () => {
  // The wizard uploaded files, listed them and never sent them: the create call
  // left them out, the repo stored `attachments: []` and the send ignored them.
  const file = {
    id: 'a1',
    name: 'Fees.pdf',
    path: '1_Fees.pdf',
    bucket: 'make-91ed8379-communication',
    type: 'application/pdf',
    size: 5,
  };
  const loaded = {
    name: 'Fees.pdf',
    type: 'application/pdf',
    url: 'https://storage.example/1_Fees.pdf',
    content: Buffer.from('%PDF-').toString('base64'),
  };

  beforeEach(() => {
    storage.files.clear();
    storage.files.set(file.path, '%PDF-');
  });

  it('keeps them on the campaign and sends them to every client', async () => {
    const campaign = await repo.createCampaign({
      subject: 'Fees',
      bodyHtml: '<p>See attached</p>',
      recipientType: 'multiple',
      selectedRecipients: [
        { id: 'c1', email: 'one@example.com' },
        { id: 'c2', email: 'two@example.com' },
      ],
      attachments: [file],
    });
    await sendCampaign(campaign.id, 'admin-1');

    expect(sendMessageMock).toHaveBeenCalledTimes(2);
    for (const [, message] of sendMessageMock.mock.calls) {
      expect(message.attachments).toEqual([expect.objectContaining(loaded)]);
    }
  });

  it('sends nothing when a file cannot be read', async () => {
    storage.files.clear();
    await expect(sendCampaign(seedCampaign({ attachments: [file] }), 'admin-1')).rejects.toThrow(
      /Fees\.pdf.*nothing was sent/,
    );
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('reads no other bucket, whatever the campaign says', async () => {
    const id = seedCampaign({ attachments: [{ ...file, bucket: 'make-91ed8379-documents' }] });
    await expect(sendCampaign(id, 'admin-1')).rejects.toThrow(/not a communication attachment/);
    expect(storage.buckets).not.toContain('make-91ed8379-documents');
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('refuses a send too large to finish, before anyone is emailed', async () => {
    storage.files.set(file.path, 'x'.repeat(3 * 1024 * 1024));
    const selectedRecipients = Array.from({ length: 100 }, (_, i) => ({
      id: `c${i}`,
      email: `c${i}@example.com`,
    }));
    const id = seedCampaign({ attachments: [file], selectedRecipients });
    await expect(sendCampaign(id, 'admin-1')).rejects.toThrow(/too large for 100 recipients/);
    expect(sendMessageMock).not.toHaveBeenCalled();
  });
});

describe('sendCampaign — external contacts', () => {
  function seedExternalGroupCampaign(): string {
    kvStore.set('communication:groups:g1', {
      id: 'g1',
      name: 'Newsletter',
      clientIds: [],
      externalContacts: [
        { email: 'one@example.com', source: 'newsletter', subscribedAt: '' },
        { email: 'two@example.com', source: 'newsletter', subscribedAt: '' },
      ],
      filterConfig: {},
    });
    return seedCampaign({
      id: 'ext-1',
      recipientType: 'group',
      selectedRecipients: [],
      selectedGroup: { id: 'g1', name: 'Newsletter' },
    });
  }

  it('asks the transport to throw so an external rejection can be classified', async () => {
    await sendCampaign(seedExternalGroupCampaign(), 'admin-1');
    expect(sendEmailMock.mock.calls[0][0]).toMatchObject({ throwOnError: true });
  });

  it('is rejected when every external address was refused terminally', async () => {
    // Without classification `rejected` never incremented for external
    // contacts, so an external-only campaign could never reach this status —
    // an invalid address was filed as a retryable `failed`.
    sendEmailMock.mockRejectedValue(new Error('SendGrid error: invalid address'));

    const result = await sendCampaign(seedExternalGroupCampaign(), 'admin-1');

    expect(result.status).toBe('rejected');
    expect(result.sent).toBe(0);
  });

  it('is failed, not rejected, when the refusal was transient', async () => {
    sendEmailMock.mockRejectedValue(new Error('network timeout'));
    expect((await sendCampaign(seedExternalGroupCampaign(), 'admin-1')).status).toBe('failed');
  });

  it('is partial when one external address landed and one did not', async () => {
    sendEmailMock
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error('SendGrid error: invalid address'));

    const result = await sendCampaign(seedExternalGroupCampaign(), 'admin-1');

    expect(result.status).toBe('partial');
    expect(result.sent).toBe(1);
  });
});

describe('sendCampaign — several groups', () => {
  function seedMultiGroupCampaign(): string {
    kvStore.set('communication:groups:g1', {
      id: 'g1',
      name: 'Allan Gray Clients',
      clientIds: ['c1', 'c2'],
      externalContacts: [{ email: 'ext@example.com', source: 'newsletter', subscribedAt: '' }],
      filterConfig: {},
    });
    kvStore.set('communication:groups:g2', {
      id: 'g2',
      name: 'Newsletter Contacts',
      clientIds: ['c2', 'c3'],
      externalContacts: [
        // Same address as g1's, different case: still one person.
        { email: 'EXT@example.com', source: 'newsletter', subscribedAt: '' },
        { email: 'other@example.com', source: 'newsletter', subscribedAt: '' },
      ],
      filterConfig: {},
    });
    return seedCampaign({
      id: 'multi-1',
      recipientType: 'group',
      selectedRecipients: [],
      selectedGroup: { id: 'g1', name: 'Allan Gray Clients' },
      selectedGroups: [
        { id: 'g1', name: 'Allan Gray Clients' },
        { id: 'g2', name: 'Newsletter Contacts' },
      ],
    });
  }

  it('sends to every selected group, once per person', async () => {
    const result = await sendCampaign(seedMultiGroupCampaign(), 'admin-1');

    // c2 sits in both groups and ext@ is listed twice: neither is mailed twice.
    const clientIds = sendMessageMock.mock.calls.map((call) => call[1].recipients[0]).sort();
    expect(clientIds).toEqual(['c1', 'c2', 'c3']);
    const externals = sendEmailMock.mock.calls.map((call) => call[0].to).sort();
    expect(externals).toEqual(['ext@example.com', 'other@example.com']);
    expect(result.sent).toBe(5);
    expect(result.status).toBe('completed');
  });

  it('does not email a client again because they are also an external contact', async () => {
    getAllClientsMock.mockResolvedValueOnce([
      { id: 'c1', email: 'Ext@Example.com', firstName: 'Ann' },
      { id: 'c2', email: 'two@example.com', firstName: 'Ben' },
      { id: 'c3', email: 'three@example.com', firstName: 'Cara' },
    ] as never);

    const result = await sendCampaign(seedMultiGroupCampaign(), 'admin-1');

    // c1 is reached through the client loop; ext@ is c1's own address.
    expect(sendMessageMock.mock.calls.map((call) => call[1].recipients[0]).sort()).toEqual([
      'c1',
      'c2',
      'c3',
    ]);
    expect(sendEmailMock.mock.calls.map((call) => call[0].to)).toEqual(['other@example.com']);
    expect(result.sent).toBe(4);
  });

  it('fails clearly when one of the selected groups no longer exists', async () => {
    const id = seedMultiGroupCampaign();
    kvStore.delete('communication:groups:g2');
    await expect(sendCampaign(id, 'admin-1')).rejects.toThrow(/Group not found/);
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('is found in history by any of its groups', async () => {
    seedMultiGroupCampaign();
    const result = await listCampaignsFiltered({
      page: 1,
      limit: 10,
      search: 'newsletter contacts',
    });
    expect(result.campaigns.map((c) => c.id)).toEqual(['multi-1']);
  });
});

describe('listCampaignsFiltered — history filters', () => {
  beforeEach(() => {
    seedCampaign({ id: 'a', status: 'completed', createdAt: '2026-01-03T00:00:00.000Z' });
    seedCampaign({ id: 'b', status: 'failed', createdAt: '2026-01-02T00:00:00.000Z' });
    seedCampaign({
      id: 'c',
      status: 'completed',
      origin: 'direct',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('returns everything, newest first, when unfiltered', async () => {
    const result = await listCampaignsFiltered({ page: 1, limit: 10 });
    expect(result.campaigns.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(result.total).toBe(3);
  });

  it('filters by status', async () => {
    const result = await listCampaignsFiltered({ page: 1, limit: 10, status: 'failed' });
    expect(result.campaigns.map((c) => c.id)).toEqual(['b']);
  });

  it('filters individual messages apart from campaigns', async () => {
    const direct = await listCampaignsFiltered({ page: 1, limit: 10, origin: 'direct' });
    expect(direct.campaigns.map((c) => c.id)).toEqual(['c']);

    // Rows predating `origin` are Communication Centre campaigns, so an absent
    // value must read as 'campaign' rather than dropping them from the list.
    const campaigns = await listCampaignsFiltered({ page: 1, limit: 10, origin: 'campaign' });
    expect(campaigns.campaigns.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('keeps every sender in the filter options regardless of the active filter', async () => {
    const result = await listCampaignsFiltered({ page: 1, limit: 10, status: 'failed' });
    expect(result.senderOptions).toEqual([{ userId: 'admin-1', label: 'User admin-1' }]);
  });
});
