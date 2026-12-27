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
const getAllClientsMock = vi.hoisted(() => vi.fn());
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
vi.mock('../supabase-sdk.ts', () => ({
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
const { createCampaign, listCampaignsFiltered, sendCampaign } =
  await import('../communication-campaigns.ts');
const repo = await import('../communication-repo.ts');
const { ClientsService } = await import('../client-management-service.ts');
const { createEmailTemplate } = await import('../email-service.ts');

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
const CLIENTS = [
  { id: 'c1', email: 'one@example.com', firstName: 'Ann', lastName: 'One' },
  { id: 'c2', email: 'two@example.com', firstName: 'Ben', lastName: 'Two' },
  { id: 'c3', email: 'three@example.com', firstName: 'Cara', lastName: 'Three' },
];

beforeEach(() => {
  kvStore.clear();
  sendMessageMock.mockReset();
  sendMessageMock.mockResolvedValue(ok);
  getAllClientsMock.mockReset().mockResolvedValue(CLIENTS);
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

  it('counts an email that went out although its portal copy was not saved', async () => {
    // Reported as "not sent", the wizard would offer to send it again.
    sendMessageMock.mockResolvedValue({
      status: 'failed',
      failureReason: 'database unavailable',
      results: [{ recipientId: 'c1', portalDelivered: false, emailStatus: 'sent' }],
    });

    expect(await sendCampaign(seedCampaign(), 'admin-1')).toMatchObject({
      status: 'completed',
      sent: 2,
    });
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

describe('sendCampaign — pressed or repeated twice', () => {
  // The browser repeats a request whose reply got lost. Each repeat used to
  // email everyone again.
  it('reports the first send instead of starting another', async () => {
    const id = seedCampaign();
    const first = await sendCampaign(id, 'admin-1');
    expect(await sendCampaign(id, 'admin-1')).toEqual(first);
    expect(first).toMatchObject({ status: 'completed', sent: 2, total: 2 });
    expect(sendMessageMock).toHaveBeenCalledTimes(2);
  });

  it('sends once when the two overlap', async () => {
    const id = seedCampaign();
    const results = await Promise.all([sendCampaign(id, 'admin-1'), sendCampaign(id, 'admin-1')]);
    expect(sendMessageMock).toHaveBeenCalledTimes(2);
    expect(results.map((r) => r.status).sort()).toEqual(['completed', 'sending']);
  });

  const message = {
    id: '6f3d2f0e-6f0f-4b6e-9d3f-0a4f7c1b2d3e',
    subject: 'Hello',
    bodyHtml: '<p>Hi</p>',
    recipientType: 'single' as const,
    selectedRecipients: [{ id: 'c1' }],
  };

  it('saves one message per id, which can change until it is sent', async () => {
    await createCampaign('admin-1', message);
    const { id } = await createCampaign('admin-1', { ...message, subject: 'Hello again' });
    expect(kvStore.size).toBe(1);
    await sendCampaign(id, 'admin-1');
    expect(sendMessageMock.mock.calls[0][1].subject).toBe('Hello again');

    expect((await createCampaign('admin-1', message)).status).toBe('completed');
    await sendCampaign(id, 'admin-1');
    expect(sendMessageMock).toHaveBeenCalledTimes(1);
  });

  it('does not touch a message of another admin', async () => {
    await createCampaign('admin-1', message);
    await expect(createCampaign('admin-2', message)).rejects.toThrow('someone else');
  });
});

describe('sendCampaign — who is reached', () => {
  const group = (clientIds: string[]) => {
    kvStore.set('communication:groups:g1', { id: 'g1', name: 'G', type: 'custom', clientIds });
    return seedCampaign({
      recipientType: 'group',
      // Stored when the message was written: both have changed since.
      selectedRecipients: [
        { id: 'c1', email: 'old@example.com' },
        { id: 'closed', email: 'closed@example.com' },
      ],
      selectedGroups: [{ id: 'g1', name: 'G' }],
    });
  };

  it("uses today's address and leaves out closed accounts", async () => {
    const result = await sendCampaign(group(['c1', 'closed']), 'admin-1');
    expect(sendMessageMock).toHaveBeenCalledTimes(1);
    expect(sendMessageMock.mock.calls[0][1].recipientEmail).toBe('one@example.com');
    expect(result).toMatchObject({ status: 'completed', total: 1 });
  });

  it('does not count a client without an address as sent', async () => {
    getAllClientsMock.mockResolvedValue([CLIENTS[0], { ...CLIENTS[1], email: '' }]);
    expect(await sendCampaign(group(['c1', 'c2']), 'admin-1')).toMatchObject({
      status: 'partial',
      sent: 1,
      total: 2,
      failureReason: 'No email address on file',
    });
  });

  it('sends nothing, and stays a draft, when the client list cannot be read', async () => {
    getAllClientsMock.mockRejectedValue(new Error('down'));
    const id = group(['c1']);
    await expect(sendCampaign(id, 'admin-1')).rejects.toThrow('down');
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect((await repo.getCampaignById(id))?.status).toBe('draft');
  });

  describe('to a group with rules', () => {
    const rules = { ageFilters: [{ min: 60 }] };
    const stored = { id: 'g1', name: 'G', type: 'custom', clientIds: ['c1'], filterConfig: rules };
    const lookUp = vi.spyOn(ClientsService.prototype, 'getAllClients');
    const born = (id: string, dateOfBirth: string) =>
      ({ id, profile: { personalInformation: { dateOfBirth } } }) as never;
    const send = () => {
      group([]);
      kvStore.set('communication:groups:g1', stored);
      return sendCampaign('camp-1', 'admin-1');
    };

    it('goes to those who match today, and leaves the group as it is stored', async () => {
      lookUp.mockResolvedValue([born('c1', '1990-01-01'), born('c2', '1950-01-01')]);
      expect(await send()).toMatchObject({ status: 'completed', sent: 1 });
      expect(sendMessageMock.mock.calls[0][1].recipients).toEqual(['c2']);
      expect(kvStore.get('communication:groups:g1')).toEqual(stored);
    });

    it('goes to nobody while it is not known who matches', async () => {
      lookUp.mockRejectedValue(new Error('down'));
      await expect(send()).rejects.toThrow(/Nothing was saved or sent/);
      expect(sendMessageMock).not.toHaveBeenCalled();
      expect((await repo.getCampaignById('camp-1'))?.status).toBe('draft');
    });
  });

  it('emails a shared mailbox once, with a portal copy for each client', async () => {
    getAllClientsMock.mockResolvedValue([CLIENTS[0], { ...CLIENTS[1], email: 'ONE@example.com' }]);
    const result = await sendCampaign(seedCampaign(), 'admin-1');
    expect(sendMessageMock.mock.calls.map(([, m]) => m.sendEmail)).toEqual([true, false]);
    expect(result).toMatchObject({ status: 'completed', sent: 2 });
  });

  it('emails a shared mailbox twice when each copy greets someone else', async () => {
    getAllClientsMock.mockResolvedValue([CLIENTS[0], { ...CLIENTS[1], email: 'one@example.com' }]);
    await sendCampaign(seedCampaign({ bodyHtml: '<p>Dear {{first_name}}</p>' }), 'admin-1');
    expect(sendMessageMock.mock.calls.map(([, m]) => m.sendEmail)).toEqual([true, true]);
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
    const campaign = await createCampaign('admin-1', {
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
    getAllClientsMock.mockResolvedValue(selectedRecipients);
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

  it('fills the merge fields, with the name made safe for HTML', async () => {
    const id = seedExternalGroupCampaign();
    kvStore.set('communication:groups:g1', {
      ...(kvStore.get('communication:groups:g1') as object),
      externalContacts: [{ email: 'x@example.com', name: 'Zoë <b> Nel', source: 'manual' }],
    });
    kvStore.set(`communication:campaigns:${id}`, {
      ...(kvStore.get(`communication:campaigns:${id}`) as object),
      subject: 'Hi {{full_name}}',
      bodyHtml: '<p>{{full_name}}</p>',
    });
    await sendCampaign(id, 'admin-1');
    expect(sendEmailMock.mock.calls[0][0]).toMatchObject({
      subject: 'Hi Zoë <b> Nel',
      html: '<html><p>Zoë &lt;b&gt; Nel</p>',
    });
    expect(createEmailTemplate).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ title: 'Hi Zoë &lt;b&gt; Nel' }),
    );
  });

  it('leaves out someone who used the unsubscribe link, and nobody else', async () => {
    const id = seedExternalGroupCampaign();
    kvStore.set('newsletter:one@example.com', {
      email: 'one@example.com',
      active: false,
      unsubscribedAt: '2026-05-01T08:00:00.000Z',
    });
    // Signed up for the newsletter and never confirmed: that is not a refusal.
    kvStore.set('newsletter:two@example.com', { email: 'two@example.com', active: false });
    const result = await sendCampaign(id, 'admin-1');
    expect(sendEmailMock.mock.calls.map((call) => call[0].to)).toEqual(['two@example.com']);
    expect(result).toMatchObject({ status: 'completed', sent: 1 });
  });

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
    ]);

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
