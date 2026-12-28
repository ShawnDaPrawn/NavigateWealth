/** Client group membership, persistence and scheduled recipient selection. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => new Map<string, unknown>());
vi.hoisted(() => {
  (globalThis as unknown as { Deno: unknown }).Deno = { env: { get: () => 'test' } };
});
const { clients, stale, sync, listUsers, mget } = vi.hoisted(() => ({
  clients: vi.fn(),
  stale: vi.fn(),
  sync: vi.fn(),
  listUsers: vi.fn(),
  mget: vi.fn(async (keys: string[]) => keys.map((key) => structuredClone(store.get(key) ?? null))),
}));
vi.mock('../client-management-service.ts', () => ({
  ClientsService: class {
    getAllClients = clients;
  },
}));
vi.mock('../provider-group-service.ts', () => ({
  isSyncStale: stale,
  syncAutoProviderGroups: sync,
}));
vi.mock('../email-service.ts', () => ({ sendEmail: vi.fn() }));
vi.mock('../supabase-sdk.ts', () => ({ createClient: vi.fn() }));
vi.mock('../kv_store.tsx', () => ({
  mget,
  get: vi.fn(async (key: string) => structuredClone(store.get(key) ?? null)),
  set: vi.fn(async (key: string, value: unknown) => void store.set(key, structuredClone(value))),
  del: vi.fn(async (key: string) => void store.delete(key)),
  getByPrefix: vi.fn(async (prefix: string) =>
    [...store].filter(([key]) => key.startsWith(prefix)).map(([, value]) => structuredClone(value)),
  ),
}));

import * as kv from '../kv_store.tsx';
import * as repo from '../communication-repo.ts';
import { createGroup, updateGroup, getAllGroups, deleteGroup } from '../communication-groups.ts';
import { recalculateGroupMembership } from '../group-matcher.ts';
import { resolveRecipients, resolveGroupMembership } from '../communication-business-logic.ts';
import type { SupabaseAdminClient } from '../communication-types.ts';

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-05-01T12:00:00Z'));
  store.clear();
  stale.mockResolvedValue(false);
  clients.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('communication lists', () => {
  it('returns every campaign and group, however many there are', async () => {
    for (let n = 0; n < 60; n++) {
      const row = { id: `r${n}`, createdAt: new Date(n * 1000).toISOString() };
      store.set(`communication:campaigns:r${n}`, row);
      store.set(`communication:groups:r${n}`, row);
    }
    expect(await repo.getAllCampaigns()).toHaveLength(60);
    expect(await repo.getAllGroups()).toHaveLength(60);
    expect((await repo.getGroups({ limit: 10 })).data).toHaveLength(10);
  });

  it('counts the outside contacts of a group with rules', () => {
    const group = {
      id: 'g',
      name: 'g',
      filterConfig: { genderFilters: ['nobody'] },
      externalContacts: [{ email: 'a@x.com' }, { email: 'b@x.com' }],
    };
    expect(recalculateGroupMembership([group], [])[0].clientCount).toBe(2);
  });

  it('refuses to delete the newsletter group', async () => {
    store.set('communication:groups:sys_newsletter_contacts', { id: 'sys_newsletter_contacts' });
    await expect(deleteGroup('sys_newsletter_contacts')).rejects.toThrow('cannot be deleted');
    expect(store.size).toBe(1);
  });
});

const past = '2024-03-01T12:00:00Z';
const contact = (email: string, name?: string) => ({
  email,
  name,
  subscribedAt: past,
  source: 'import',
});
const outside = contact('guest@example.com');
const productFilters = [{ provider: 'acme', type: 'risk' }];

describe('communication group membership', () => {
  it('normalises profile and policy formats without adding inactive clients or archived policies', async () => {
    const personal = {
      gender: 'female',
      nationality: 'ZA',
      maritalStatus: 'married',
      dateOfBirth: '1984-02-15',
      grossIncome: 50000,
      netIncome: 40000,
    };
    const job = { occupation: 'Teacher', employmentStatus: 'employed' };
    const extra = { dependants: 2, retirementAge: 65 };
    clients.mockResolvedValue([
      {
        id: 'flat',
        firstName: 'Ana',
        profile: { ...personal, ...job, ...extra, netWorth: 300000 },
      },
      {
        id: 'nested',
        profile: {
          personalInformation: { ...personal, grossIncome: undefined },
          employmentInformation: job,
          financialInformation: { netWorth: 200000 },
          additionalInformation: extra,
        },
      },
      { id: 'legacy' },
      { id: 'archived' },
      { id: 'missing' },
      { id: 'deleted', deleted: true },
      { id: 'suspended', suspended: true },
    ]);
    store.set('policies:client:flat', [
      { providerName: 'Acme', categoryId: 'Risk' },
      { archived: true },
    ]);
    store.set('policies:client:nested', { policies: [{ provider: 'Beta', type: 'Health' }] });
    store.set('policies:client:legacy', { value: [{ insurerName: 'Gamma', productType: 'Life' }] });
    store.set('policies:client:archived', [{ provider: 'Acme', archived: true }]);

    const rows = await repo.fetchMatcherClients();
    expect(rows.map((r) => r.id)).toEqual(['flat', 'nested', 'legacy', 'archived', 'missing']);
    expect(mget).toHaveBeenCalledWith(rows.map((r) => 'policies:client:' + r.id));
    for (const row of rows.slice(0, 2)) {
      expect(row).toMatchObject({
        ...job,
        ...extra,
        country: 'ZA',
        maritalStatus: 'married',
        gender: 'female',
        age: 42,
      });
    }
    expect(rows[0]).toMatchObject({
      income: 50000,
      netWorth: 300000,
      products: [{ provider: 'Acme', type: 'Risk' }],
    });
    expect(rows[1]).toMatchObject({
      income: 40000,
      netWorth: 200000,
      products: [{ provider: 'Beta', type: 'Health' }],
    });
    expect(rows[2].products).toEqual([{ provider: 'Gamma', type: 'Life' }]);
    expect(rows.slice(3).map((r) => r.products)).toEqual([[], []]);
  });

  it('recalculates changed filters while preserving outside contacts and leaves manual edits intact', async () => {
    clients.mockResolvedValue([{ id: 'one' }, { id: 'two', profile: { occupation: 'teacher' } }]);
    store.set('policies:client:one', [{ providerName: 'Acme', categoryId: 'RISK' }]);
    const group = await createGroup({
      name: 'Advice',
      createdBy: 'admin',
      type: 'custom',
      description: 'Annual review',
      color: 'blue',
      filterConfig: { productFilters },
      externalContacts: [outside],
    });
    expect(await repo.getGroup(group.id)).toMatchObject({
      clientIds: ['one'],
      clientCount: 2,
      createdBy: 'admin',
    });
    const updated = await updateGroup(group.id, {
      filterConfig: { occupationFilters: ['Teacher'] },
    });
    expect(updated).toMatchObject({
      clientIds: ['two'],
      clientCount: 2,
      externalContacts: [outside],
    });
    await updateGroup(group.id, { name: 'Renamed' });
    expect(clients).toHaveBeenCalledTimes(2);
    await updateGroup(group.id, {
      clientIds: ['one'],
      filterConfig: { occupationFilters: [] },
      externalContacts: [],
    });
    await repo.recalculateAllGroupMemberships();
    expect(await repo.getGroupById(group.id)).toMatchObject({
      name: 'Renamed',
      clientIds: ['one'],
      clientCount: 1,
    });
    await deleteGroup(group.id);
    expect(await repo.getGroup(group.id)).toBeNull();
    await expect(updateGroup(group.id, { name: 'Missing' })).rejects.toThrow('Group not found');
  });

  it('keeps hand-picked clients next to the ones the rules match', async () => {
    clients.mockResolvedValue([{ id: 'one' }, { id: 'two' }, { id: 'three' }]);
    const policy = [{ providerName: 'Acme', categoryId: 'RISK' }];
    store.set('policies:client:one', policy);
    const { id } = await createGroup({
      name: 'Advice',
      clientIds: ['two'],
      filterConfig: { productFilters },
    });
    expect(await repo.getGroup(id)).toMatchObject({ clientIds: ['one', 'two'], clientCount: 2 });

    // Later the rules match somebody else. The person who was chosen stays.
    store.set('policies:client:one', []);
    store.set('policies:client:three', policy);
    await repo.recalculateAllGroupMemberships();
    expect(await repo.getGroup(id)).toMatchObject({ clientIds: ['three', 'two'] });

    await updateGroup(id, { clientIds: [], filterConfig: { productFilters } });
    expect(await repo.getGroup(id)).toMatchObject({ clientIds: ['three'], clientCount: 1 });
  });

  it('does not undo a group saved while the refresh is reading the clients', async () => {
    store.set('communication:groups:manual', { id: 'manual', clientIds: ['a'] });
    store.set('communication:groups:rules', { id: 'rules', filterConfig: { productFilters } });
    clients.mockImplementation(async () => {
      store.set('communication:groups:manual', { id: 'manual', clientIds: ['a', 'b'] });
      store.set('communication:groups:rules', { id: 'rules', name: 'Renamed' });
      return [];
    });
    await repo.recalculateAllGroupMemberships();
    expect(await repo.getGroup('manual')).toEqual({ id: 'manual', clientIds: ['a', 'b'] });
    expect(await repo.getGroup('rules')).toEqual({ id: 'rules', name: 'Renamed' });
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('refreshes a stale dynamic group and provider groups from the same active client snapshot', async () => {
    clients.mockResolvedValue([
      {
        id: 'a',
        firstName: 'Ana',
        lastName: 'Lee',
        email: 'ana@example.com',
        accountType: 'Retail',
      },
      { id: 'b', email: 'b@example.com' },
      { id: 'inactive', suspended: true },
      { id: 'deleted', deleted: true },
    ]);
    store.set('policies:client:a', [{ provider: 'Acme', type: 'Risk' }]);
    store.set('communication:groups:dynamic', {
      id: 'dynamic',
      updatedAt: past,
      filterConfig: { productFilters },
    });
    store.set('communication:groups:manual', { id: 'manual', clientIds: ['b'] });
    const rows = await getAllGroups();
    expect(rows[0]).toMatchObject({ id: 'sys_all', type: 'system', clientCount: 2 });
    expect(rows).toContainEqual(
      expect.objectContaining({ id: 'dynamic', clientIds: ['a'], clientCount: 1 }),
    );
    expect(rows).toContainEqual(expect.objectContaining({ id: 'manual', clientIds: ['b'] }));
    expect(sync.mock.calls[0][0].map((c: { id: string }) => c.id)).toEqual(['a', 'b']);
    await getAllGroups();
    expect(mget).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(store.has('communication:groups:sys_all')).toBe(false);
  });

  it('returns the saved groups if provider refresh fails and reports zero when clients are unavailable', async () => {
    const manual = await createGroup({ name: 'Manual', clientIds: ['a'] });
    stale.mockResolvedValue(true);
    sync.mockRejectedValue(new Error('Refresh unavailable'));
    clients.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('Directory offline'));
    expect(await getAllGroups()).toEqual([
      expect.objectContaining({ id: 'sys_all', clientCount: 0 }),
      manual,
    ]);
    expect(sync).toHaveBeenCalledWith([]);
    expect(mget).not.toHaveBeenCalled();
  });

  it('keeps non-product filters usable when policies cannot be loaded', async () => {
    clients.mockResolvedValue([{ id: 'a', profile: { nationality: 'ZA' } }]);
    mget.mockRejectedValueOnce(new Error('Policy storage offline'));
    const group = await createGroup({ name: 'Local', filterConfig: { countryFilters: ['za'] } });
    expect(group.clientIds).toEqual(['a']);
    expect(group.clientCount).toBe(1);
  });

  describe('while the clients or their policies cannot be read', () => {
    const products = { filterConfig: { productFilters } };
    beforeEach(() => {
      clients.mockResolvedValue([{ id: 'a' }]);
      store.set('policies:client:a', [{ provider: 'Acme', type: 'Risk' }]);
    });

    it('saves no group with rules, because nobody knows who is in it', async () => {
      const group = await createGroup({ name: 'Acme', ...products });
      expect(group.clientIds).toEqual(['a']);
      mget.mockRejectedValue(new Error('Policy storage offline'));
      const refusal = { statusCode: 503, message: expect.stringContaining('Nothing was saved') };
      await expect(createGroup({ name: 'Second', ...products })).rejects.toMatchObject(refusal);
      await expect(updateGroup(group.id, { name: 'Renamed', ...products })).rejects.toMatchObject(
        refusal,
      );
      expect([...store.values()].filter((row) => (row as { name?: string }).name)).toEqual([group]);
    });

    it('leaves the provider groups alone', async () => {
      stale.mockResolvedValue(true);
      mget.mockRejectedValue(new Error('Policy storage offline'));
      await getAllGroups();
      expect(sync).not.toHaveBeenCalled();
    });
  });

  it('does not keep a rule that was added and left blank', async () => {
    clients.mockResolvedValue([{ id: 'a', profile: { nationality: 'ZA', age: 40 } }]);
    const group = await createGroup({
      name: 'Two rows',
      clientIds: ['picked'],
      filterConfig: { ageFilters: [{}], productFilters: [{}] },
    });
    expect(group).toMatchObject({ filterConfig: {}, clientIds: ['picked'] });
    expect(clients).not.toHaveBeenCalled();
  });

  it('counts a birthday from the day itself, in South Africa', async () => {
    const dateOfBirth = '1961-05-02';
    clients.mockResolvedValue([{ id: 'a', profile: { personalInformation: { dateOfBirth } } }]);
    const age = async (now: string) => {
      vi.setSystemTime(new Date(now));
      return (await repo.fetchMatcherClients(false))[0].age;
    };
    expect(await age('2026-05-01T21:59:00Z')).toBe(64);
    expect(await age('2026-05-01T22:00:00Z')).toBe(65);
  });

  it.each(['sys_all', 'sys_provider_acme'])(
    'protects %s from replacement and deletion',
    async (id) => {
      await expect(updateGroup(id, { clientIds: ['other'] })).rejects.toThrow('cannot be modified');
      await expect(deleteGroup(id)).rejects.toThrow('cannot be deleted');
      expect(store.size).toBe(0);
    },
  );
});

describe('newsletter group changes', () => {
  const id = 'sys_newsletter_contacts';
  it('unsubscribes removed contacts and preserves original confirmation and source on reactivation', async () => {
    const retained = {
      email: 'saved@example.com',
      firstName: 'Ann',
      surname: 'Lee',
      source: 'form',
      subscribedAt: past,
      confirmedAt: past,
    };
    store.set('communication:groups:' + id, {
      id,
      type: 'system',
      externalContacts: [outside, contact('unknown@example.com'), contact('broken'), contact('')],
    });
    store.set('newsletter:' + outside.email, { ...outside, active: true });
    store.set('newsletter:' + retained.email, {
      ...retained,
      active: false,
      removedBy: 'admin',
      unsubscribedAt: past,
    });
    await updateGroup(id, {
      externalContacts: [
        contact('  SAVED@example.com  '),
        contact('new@example.com', 'Ava van Rijn'),
        contact('invalid'),
        contact(''),
      ],
    });
    expect(store.get('newsletter:' + outside.email)).toMatchObject({
      active: false,
      unsubscribedAt: expect.any(String),
      removedBy: 'admin',
    });
    expect(store.get('newsletter:' + retained.email)).toMatchObject({
      ...retained,
      name: 'Ann Lee',
      active: true,
      confirmed: true,
      unsubscribedAt: null,
      removedBy: null,
    });
    expect(store.get('newsletter:new@example.com')).toMatchObject({
      firstName: 'Ava',
      surname: 'van Rijn',
      subscribedAt: past,
      source: 'Admin Manual Upload',
      active: true,
    });
    expect([...store.keys()].filter((key) => key.startsWith('newsletter:'))).toHaveLength(3);
  });

  it('leaves somebody out who unsubscribed while the group was open', async () => {
    const left = {
      active: false,
      unsubscribedAt: '2026-05-01T11:00:00.000Z',
      removedBy: 'one-click',
    };
    const gone = contact('gone@example.com');
    const listed = contact('listed@example.com');
    store.set('newsletter:gone@example.com', { email: gone.email, ...left });
    store.set('newsletter:listed@example.com', { email: listed.email, ...left });
    // Leaving took one of them off the list. The editor still shows both.
    store.set('communication:groups:' + id, { id, type: 'system', externalContacts: [listed] });
    await updateGroup(id, {
      externalContacts: [gone, { ...listed, name: 'Lee Listed' }, contact('new@example.com')],
    });
    expect(store.get('newsletter:gone@example.com')).toMatchObject(left);
    expect(store.get('newsletter:listed@example.com')).toMatchObject(left);
    expect(store.get('newsletter:new@example.com')).toMatchObject({ active: true });

    const again = { ...gone, subscribedAt: '2026-05-01T12:00:00.000Z' };
    store.set('communication:groups:' + id, { id, type: 'system', externalContacts: [] });
    await updateGroup(id, { externalContacts: [again] });
    expect(store.get('newsletter:gone@example.com')).toMatchObject({
      active: true,
      unsubscribedAt: null,
    });
  });

  it('handles first import, resolves duplicate addresses once and keeps an existing display name', async () => {
    store.set('communication:groups:' + id, { id });
    store.set('newsletter:' + outside.email, { name: 'Existing name' });
    await updateGroup(id, {
      externalContacts: [outside, contact('GUEST@example.com'), contact('blank@example.com')],
    });
    expect(store.get('newsletter:' + outside.email)).toMatchObject({
      name: 'Existing name',
      active: true,
    });
    expect(store.get('newsletter:blank@example.com')).toMatchObject({
      name: '',
      firstName: '',
      surname: '',
      active: true,
    });
    expect(store.size).toBe(3);
    expect(
      vi.mocked(kv.set).mock.calls.filter(([key]) => key === 'newsletter:' + outside.email),
    ).toHaveLength(1);
  });
});

describe('scheduled recipients', () => {
  const supabase: SupabaseAdminClient = {
    auth: { admin: { listUsers } },
    storage: { listBuckets: vi.fn(), from: vi.fn(), createBucket: vi.fn() },
  };
  const group = { id: 'advice', type: 'custom' };
  const selection = {
    recipientType: 'group' as const,
    selectedRecipients: [],
    selectedGroup: group,
  };
  function users(...ids: string[]) {
    listUsers.mockResolvedValue({
      data: { users: ids.map((id) => ({ id, email: id + '@example.com' })) },
      error: null,
    });
  }
  function profile(userId: string, personalInformation: Record<string, unknown>) {
    store.set('user_profile:' + userId + ':personal_info', { userId, personalInformation });
  }

  it('drops blocked accounts from selected recipients even when the profile and security records differ', async () => {
    const ids = ['closed', 'suspended', 'deleted', 'legacy', 'active', 'unselected'];
    users(...ids);
    for (const userId of ids.slice(0, 2)) {
      store.set('user_profile:' + userId + ':personal_info', { userId, accountStatus: userId });
    }
    store.set('security:deleted', { userId: 'deleted', deleted: true });
    store.set('security:legacy', { suspended: true });
    profile('active', { cellphoneNumber: '+27800000000', products: [{ type: 'legacy' }] });
    store.set('policies:client:active', [
      { clientId: 'active', providerName: 'Beta', categoryId: 'Life' },
    ]);
    const selectedRecipients = ids.slice(0, -1).map((id) => ({ id }));
    const rows = await resolveRecipients(
      { recipientType: 'multiple', selectedRecipients },
      supabase,
    );
    expect(rows.map((row) => row.id)).toEqual(['active']);
    expect(rows[0]).toMatchObject({
      phone: '+27800000000',
      products: [{ provider: 'Beta', type: 'Life' }],
    });
    expect(
      await resolveRecipients({ recipientType: 'single', selectedRecipients }, supabase),
    ).toEqual([]);
  });

  it('combines manual members and matching clients, then reuses only the cached contact details', async () => {
    const base = {
      netWorth: 100,
      dateOfBirth: '1985-04-01',
      maritalStatus: 'married',
      employmentStatus: 'employed',
      products: [{ provider: 'ACME', type: 'RISK' }],
    };
    const filters = {
      productFilters,
      netWorthFilters: [{ min: 100, max: 200 }],
      ageFilters: [{ min: 30, max: 60 }],
      maritalStatusFilters: ['married'],
      employmentStatusFilters: ['employed'],
    };
    const cases = {
      manual: {},
      eligible: base,
      matching: { ...base, netWorth: 199 },
      upperBound: { ...base, netWorth: 200 },
      low: { ...base, netWorth: 99 },
      noDate: { ...base, dateOfBirth: null },
      young: { ...base, dateOfBirth: '2020-01-01' },
      unknown: { ...base, maritalStatus: null },
      jobless: { ...base, employmentStatus: null },
      wrongProduct: { ...base, products: [{ provider: 'ACME', type: 'health' }] },
    };
    users(...Object.keys(cases));
    Object.entries(cases).forEach(([id, entry]) => profile(id, entry));
    store.set('communication:groups:' + group.id, {
      ...group,
      clientIds: ['manual', 'eligible'],
      filterConfig: filters,
    });
    const rows = await resolveRecipients(selection, supabase);
    expect(rows.map((row) => row.id)).toEqual(['manual', 'eligible', 'matching']);
    const contacts = rows.map(({ id, email, firstName, lastName, phone }) => ({
      id,
      email,
      firstName,
      lastName,
      phone,
    }));
    expect(await repo.getGroupMembersCache(group.id)).toEqual(contacts);
    expect(await resolveRecipients(selection, supabase)).toEqual(contacts);
    expect(listUsers).toHaveBeenCalledTimes(1);
    await repo.deleteGroupMembersCache(group.id);
    expect(await repo.getGroupMembersCache(group.id)).toBeNull();
  });

  it('allows open-ended bands and type-only rules without requiring a provider', async () => {
    users('low', 'high', 'other');
    for (const [id, netWorth, type] of [
      ['low', 10, 'Risk'],
      ['high', 1000, 'risk'],
      ['other', 50, 'Health'],
    ]) {
      profile(String(id), { netWorth, products: [{ type }], dateOfBirth: '1990-04-03' });
    }
    const config = {
      productFilters: [{ type: 'risk' }],
      netWorthFilters: [{ max: 50 }, { min: 1000 }],
      ageFilters: [{ max: 18 }, { min: 21 }],
    };
    const saved = await createGroup({ name: 'Band' });
    const all = await resolveRecipients(
      { ...selection, selectedGroup: { id: 'sys_all', type: 'system' } },
      supabase,
    );
    const members = await resolveGroupMembership({ ...saved, filterConfig: config }, all);
    expect(members.map((m) => m.id)).toEqual(['low', 'high']);
  });

  it('does not cache an empty result on auth or profile failure', async () => {
    users('a');
    listUsers.mockResolvedValueOnce({ error: new Error('Auth offline') });
    await expect(resolveRecipients(selection, supabase)).rejects.toThrow('Auth offline');
    mget.mockRejectedValueOnce(new Error('Profiles offline'));
    await expect(resolveRecipients(selection, supabase)).rejects.toThrow('Profiles offline');
    expect(await repo.getGroupMembersCache(group.id)).toBeNull();
  });
});
