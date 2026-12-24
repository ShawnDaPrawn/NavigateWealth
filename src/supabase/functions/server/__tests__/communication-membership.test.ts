/** Dynamic membership through preview, save, maintenance and delivery. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno: unknown }).Deno = { env: { get: () => 'test' } };
});
const profiles = vi.hoisted(() => vi.fn());
const sendMessage = vi.hoisted(() => vi.fn());
const sendEmail = vi.hoisted(() => vi.fn());
const listSubscribers = vi.hoisted(() => vi.fn());
vi.mock('../newsletter-service.ts', () => ({ listSubscribers, getStats: vi.fn() }));
const clients = [
  { id: 'a', email: 'a@example.com', firstName: 'Ann', lastName: 'A' },
  { id: 'b', email: 'b@example.com', firstName: 'Ben', lastName: 'B' },
];
vi.mock('../client-management-service.ts', () => ({
  ClientsService: class {
    getAllClients = profiles;
  },
}));
vi.mock('../communication-messaging.ts', () => ({
  sendMessage,
  getAllClients: async () => clients,
}));
vi.mock('../email-service.ts', () => ({
  sendEmail,
  createEmailTemplate: (body: string) => body,
  getFooterSettings: async () => ({}),
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({ createClient: vi.fn() }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { kvStore } = await import('./helpers/contract-harness.ts');
const kv = await import('../kv_store.tsx');
const repo = await import('../communication-repo.ts');
const { previewGroupMembers } = await import('../communication-group-preview.ts');
const { CreateGroupSchema, UpdateGroupSchema } = await import('../communication-validation.ts');
const { createCampaign, sendCampaign } = await import('../communication-campaigns.ts');
const studio = await import('../newsletter-studio-service.ts');
const { processScheduledCampaigns } = await import('../communication-scheduler.ts');

const female = { genderFilters: ['Female'] };
const byProvider = { productFilters: [{ provider: 'One' }] };
const initial = [
  { ...clients[0], profile: { gender: 'Female', dateOfBirth: '1961-12-24' } },
  { ...clients[1], profile: { gender: 'Male', dateOfBirth: '1990-11-15' } },
];
const changed = [
  { ...clients[0], profile: { gender: 'Male' } },
  { ...clients[1], profile: { gender: 'Female' } },
];
const campaign = (ids: string[], scheduled = false) =>
  createCampaign('admin', {
    subject: 'Quarterly update',
    bodyHtml: '<p>Update</p>',
    channel: 'email',
    recipientType: 'group',
    selectedRecipients: [],
    selectedGroups: ids.map((id) => ({ id, name: 'Group', type: 'custom' })),
    scheduling: scheduled
      ? { type: 'scheduled', startDate: '2099-01-01T00:00:00Z' }
      : { type: 'immediate' },
  });
const sentTo = () => sendMessage.mock.calls.flatMap(([, message]) => message.recipients);

beforeEach(() => {
  kvStore.clear();
  listSubscribers.mockReset().mockResolvedValue([]);
  sendMessage.mockReset().mockResolvedValue({ status: 'completed' });
  sendEmail.mockReset().mockResolvedValue(true);
  profiles.mockReset().mockResolvedValue(initial);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T01:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('confirm the whole audience before sending', () => {
  it('keeps a draft and sends only to the new match after a failed refresh', async () => {
    const group = await repo.createGroup({ name: 'Test', filterConfig: female });
    expect(group.clientIds).toEqual(['a']);
    const { id } = await campaign([group.id]);
    profiles.mockResolvedValue(changed);
    expect((await previewGroupMembers(female)).clients.map((c) => c.id)).toEqual(['b']);
    profiles.mockRejectedValueOnce(new Error('profile service unavailable'));
    await expect(sendCampaign(id, 'admin')).rejects.toThrow(/confirm current group membership/i);
    expect(sendMessage).not.toHaveBeenCalled();
    expect((await repo.getCampaign(id))?.status).toBe('draft');
    expect((await repo.getGroup(group.id))?.clientIds).toEqual(['a']);
    await sendCampaign(id, 'admin');
    expect(sentTo()).toEqual(['b']);
  });

  it('preserves provider members and blocks other groups and external contacts if the policy lookup fails', async () => {
    kvStore.set('policies:client:a', [{ providerName: 'One' }]);
    const group = await repo.createGroup(
      CreateGroupSchema.parse({
        name: 'Test',
        filterConfig: byProvider,
        externalContacts: [{ email: 'guest@example.com' }],
      }),
    );
    const second = await repo.createGroup({ name: 'Manual', clientIds: ['b'] });
    const { id } = await campaign([second.id, group.id]);
    vi.mocked(kv.mget).mockRejectedValueOnce(new Error('offline'));
    await expect(sendCampaign(id, 'admin')).rejects.toThrow('Nothing was sent');
    expect((await repo.getGroup(group.id))?.clientIds).toEqual(['a']);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(await sendCampaign(id, 'admin')).toMatchObject({ sent: 3, total: 3 });
    expect(sentTo().sort()).toEqual(['a', 'b']);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'guest@example.com' }));
  });

  it('records a failed scheduled send rather than mailing the cached list', async () => {
    const group = await repo.createGroup({ name: 'Test', filterConfig: female });
    const { id } = await campaign([group.id], true);
    profiles.mockRejectedValueOnce(new Error('offline'));
    expect(await processScheduledCampaigns(new Date('2099-01-01T01:00:00Z'))).toMatchObject({
      status: 'failed',
      sent: 0,
    });
    expect((await repo.getCampaign(id))?.failureReason).toContain('Nothing was sent');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('keeps failed edits and maintenance from replacing the last valid membership', async () => {
    const group = await repo.createGroup({ name: 'Test', filterConfig: female });
    vi.mocked(kv.mget)
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'));
    await expect(repo.updateGroup(group.id, { filterConfig: byProvider })).rejects.toThrow(
      'offline',
    );
    await expect(repo.recalculateAllGroupMemberships()).rejects.toThrow('offline');
    expect(await repo.getGroup(group.id)).toEqual(group);
  });
});

describe('membership rules', () => {
  it('ignores blank ranges including already stored rows but keeps zero as a valid bound', async () => {
    const filterConfig = { ageFilters: [{ min: 50 }, {}] };
    expect((await previewGroupMembers(filterConfig)).clients.map((c) => c.id)).toEqual(['a']);
    const group = await repo.createGroup(CreateGroupSchema.parse({ name: 'Test', filterConfig }));
    expect(group.filterConfig).toEqual({ ageFilters: [{ min: 50 }] });
    expect(group.clientIds).toEqual(['a']);
    expect((await previewGroupMembers({ ageFilters: [{}] })).count).toBe(0);
    expect(
      UpdateGroupSchema.parse({ filterConfig: { dependantCountFilters: [{}, { max: 0 }] } })
        .filterConfig?.dependantCountFilters,
    ).toEqual([{ max: 0 }]);
  });

  it.each([{ ageFilters: [{}] }, { productFilters: [{}] }])(
    'applies the same rules to a stored blank category as to the validated preview: %j',
    async (blank) => {
      const filterConfig = { ...female, ...blank };
      const preview = await previewGroupMembers(
        CreateGroupSchema.parse({ name: 'Test', filterConfig }).filterConfig!,
      );
      expect(preview.clients.map((c) => c.id)).toEqual(['a']);
      kvStore.set('communication:groups:legacy', {
        id: 'legacy',
        name: 'Legacy',
        filterConfig,
        clientIds: ['b'],
      });
      await repo.recalculateAllGroupMemberships();
      expect((await repo.getGroup('legacy'))?.clientIds).toEqual(['a']);
      await sendCampaign((await campaign(['legacy'])).id, 'admin');
      expect(sentTo()).toEqual(['a']);
      kvStore.set('communication:groups:empty', {
        id: 'empty',
        name: 'Empty',
        filterConfig: blank,
        clientIds: ['a', 'b'],
      });
      await expect(sendCampaign((await campaign(['empty'])).id, 'admin')).rejects.toThrow(
        'Group has no members',
      );
      expect(sentTo()).toEqual(['a']);
    },
  );

  it('adds hand-picked clients to rule matches, keeps overlaps once and skips closed accounts', async () => {
    const group = await repo.createGroup(
      CreateGroupSchema.parse({
        name: 'Test',
        clientIds: ['b', 'b', 'closed'],
        filterConfig: female,
      }),
    );
    expect(group).toMatchObject({
      manualClientIds: ['b', 'closed'],
      clientIds: ['a', 'b'],
      clientCount: 2,
    });
    await repo.recalculateAllGroupMemberships();
    expect((await repo.getGroup(group.id))?.clientIds).toEqual(['a', 'b']);
    await sendCampaign((await campaign([group.id])).id, 'admin');
    expect(sentTo()).toEqual(['a', 'b']);
    profiles.mockResolvedValue(changed);
    await repo.recalculateAllGroupMemberships();
    expect((await repo.getGroup(group.id))?.clientIds).toEqual(['b']);
    const updated = await repo.updateGroup(group.id, { manualClientIds: ['a', 'b'] });
    expect(updated.clientIds).toEqual(['a', 'b']);
    expect((await repo.updateGroup(group.id, { filterConfig: {} })).clientIds).toEqual(['a', 'b']);
  });

  it('does not pin old rule matches after an older editor resubmits a saved group', async () => {
    kvStore.set('communication:groups:legacy', {
      id: 'legacy',
      name: 'Test',
      filterConfig: female,
      clientIds: ['a'],
    });
    profiles.mockResolvedValue(changed);
    await repo.recalculateAllGroupMemberships();
    expect((await repo.getGroup('legacy'))?.clientIds).toEqual(['b']);
    const group = await repo.updateGroup('legacy', { filterConfig: female, clientIds: ['a'] });
    expect(group).toMatchObject({ manualClientIds: [], clientIds: ['b'] });
    expect((await repo.updateGroup('legacy', { filterConfig: {} })).clientIds).toEqual([]);
  });

  it('preserves actual manual picks through a legacy edit without an explicit selection', async () => {
    const group = await repo.createGroup({ name: 'Test', clientIds: ['b'], filterConfig: female });
    const edit = await repo.updateGroup(group.id, { clientIds: ['a'], filterConfig: female });
    expect(edit).toMatchObject({ manualClientIds: ['b'], clientIds: ['a', 'b'] });
    expect((await repo.updateGroup(group.id, { manualClientIds: [] })).clientIds).toEqual(['a']);
  });

  it.each([
    ['2026-12-23T21:59:59Z', 0],
    ['2026-12-23T22:00:00Z', 1],
    ['2026-12-24T01:00:00Z', 1],
    ['2026-12-25T01:00:00Z', 1],
  ])('uses the birthday in South Africa at %s', async (now, count) => {
    vi.setSystemTime(new Date(now));
    expect((await previewGroupMembers({ ageFilters: [{ min: 65 }] })).count).toBe(count);
  });
});

describe('Newsletter Studio live membership', () => {
  it('uses only the selected groups, refreshes empty lists, honours opt-outs and never pins matches', async () => {
    const group = await repo.createGroup({ name: 'Test', filterConfig: byProvider });
    const second = await repo.createGroup({ name: 'Other', clientIds: ['a'] });
    expect(group.clientCount).toBe(0);
    kvStore.set('policies:client:b', [{ providerName: 'One' }]);
    listSubscribers.mockResolvedValue([
      { email: 'sub@example.com', active: true, confirmed: true },
    ]);
    const lists = await studio.listAudienceLists();
    expect(lists.find((l) => l.id === group.id)).toMatchObject({ clientCount: 1, memberCount: 1 });
    const audience = await studio.resolveAudience([group.id]);
    expect(audience.items.map((item) => item.email)).toEqual(['b@example.com']);
    expect((await repo.getGroup(group.id))?.clientIds).toEqual([]);
    listSubscribers.mockResolvedValue([
      { email: 'b@example.com', active: false },
      { email: 'sub@example.com', active: true, confirmed: true },
    ]);
    const combined = await studio.resolveAudience([group.id, second.id, 'sys_newsletter_contacts']);
    expect(combined.items.map((item) => item.email).sort()).toEqual([
      'a@example.com',
      'sub@example.com',
    ]);
    expect(combined.excludedUnsubscribed).toBe(1);
    await expect(studio.resolveAudience([second.id, 'deleted'])).rejects.toThrow(
      /Unknown audience list/,
    );
  });

  it('never freezes a stale or partial newsletter audience during a lookup failure and retries with the latest matches', async () => {
    kvStore.set('policies:client:a', [{ providerName: 'One' }]);
    const group = await repo.createGroup(
      CreateGroupSchema.parse({
        name: 'Providers',
        filterConfig: byProvider,
        externalContacts: [{ email: 'outside@example.com' }],
      }),
    );
    const { id } = await studio.createCampaign(
      { title: 'Test', description: 'A test', listIds: [group.id] },
      'admin',
    );
    const key = 'nlstudio:campaign:' + id;
    kvStore.set(key, { ...(kvStore.get(key) as object), pdf: { fileName: 'test.pdf' } });
    kvStore.delete('policies:client:a');
    kvStore.set('policies:client:b', [{ providerName: 'One' }]);
    vi.mocked(kv.mget)
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'));
    await expect(studio.listAudienceLists()).rejects.toThrow('offline');
    await expect(studio.sendCampaignNow(id)).rejects.toThrow('offline');
    expect(kvStore.get(key)).toMatchObject({ status: 'draft' });
    expect(kvStore.has('nlstudio:audience:' + id)).toBe(false);
    expect((await repo.getGroup(group.id))?.clientIds).toEqual(['a']);
    expect(await studio.sendCampaignNow(id)).toMatchObject({ status: 'queued', recipientCount: 2 });
    expect(kvStore.get('nlstudio:audience:' + id)).toMatchObject({
      items: [{ email: 'outside@example.com' }, { email: 'b@example.com' }],
    });
  });
});
