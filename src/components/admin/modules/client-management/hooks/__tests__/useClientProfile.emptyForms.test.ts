/**
 * A form that "Add" opened on a client's file is not part of the file until
 * somebody fills it in, and not stored half filled in.
 *
 * Every save sends the whole profile. An empty form that stood open went along:
 * "Add family member" and then "Save" on a bank account stored a person without
 * a name.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client, ProfileData } from '../../types';
import { useClientProfile } from '../useClientProfile';

const { fetchQuery, fetchClientProfile, updateClientProfile } = vi.hoisted(() => ({
  fetchQuery: vi.fn(),
  fetchClientProfile: vi.fn(),
  updateClientProfile: vi.fn(),
}));
const queryClient = { fetchQuery, setQueryData: vi.fn(), invalidateQueries: vi.fn() };

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => queryClient }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/utils/api/client', () => ({ api: { post: vi.fn() } }));
vi.mock('../../api', () => ({
  clientApi: { fetchClientProfile, updateClientProfile },
  getClientProfileQueryOptions: (id: string) => ({ queryKey: ['client-profile', id] }),
}));
vi.mock('../queryKeys', () => ({
  clientKeys: { lists: () => ['clients'], detail: (id: string) => ['clients', id] },
}));

const client = { id: 'client-1', firstName: 'Test', lastName: 'Client' } as unknown as Client;
const CAR = { id: 'car', type: 'Vehicle', name: 'Car', ownershipType: 'Sole', value: 120000 };
const EMPLOYER = { id: 'e', employerName: 'One', jobTitle: 'Clerk', industry: 'Mining' };
const stored = {
  firstName: 'Test',
  lastName: 'Client',
  assets: [CAR],
  employers: [{ ...EMPLOYER, isPrimary: true }],
};

/** Every list: its name in the handlers, and the set of its open entries. */
const LISTS = [
  ['assets', 'Asset', 'assetsInEditMode'],
  ['liabilities', 'Liability', 'liabilitiesInEditMode'],
  ['familyMembers', 'FamilyMember', 'familyMembersInEditMode'],
  ['bankAccounts', 'BankAccount', 'bankAccountsInEditMode'],
  ['employers', 'Employer', 'employersInEditMode'],
  ['chronicConditions', 'ChronicCondition', 'chronicConditionsInEditMode'],
  ['identityDocuments', 'IdentityDocument', 'identityDocsInEditMode'],
] as const;

async function open(record: object = stored) {
  fetchQuery.mockResolvedValue(record);
  fetchClientProfile.mockResolvedValue({ success: true, data: record });
  const hook = renderHook((props: { client: Client }) => useClientProfile(props.client), {
    initialProps: { client },
  });
  await waitFor(() => expect(hook.result.current.state.loading).toBe(false));
  const state = () => hook.result.current.state;
  const run = async (handler: string, ...args: unknown[]) => {
    let answer: unknown;
    await act(async () => {
      const actions = hook.result.current.actions as unknown as Record<
        string,
        (...given: unknown[]) => unknown
      >;
      answer = await actions[handler](...args);
    });
    return answer;
  };
  const last = (list: (typeof LISTS)[number][0]) => state().profileData[list].at(-1)?.id as string;
  return { ...hook, state, run, last };
}
const sent = () => updateClientProfile.mock.lastCall?.[1] as ProfileData;

beforeEach(() => {
  vi.clearAllMocks();
  updateClientProfile.mockReset().mockResolvedValue(undefined);
});

describe.each(LISTS)('a form that "Add" opened for %s', (list, name, openSet) => {
  const before = (stored as Record<string, unknown>)[list] ?? [];

  it('is not a change, is not stored with the rest, and closes with "Save changes"', async () => {
    const { run, state } = await open();
    await run(`add${name}`, 'passport');
    expect(state()[openSet].size).toBe(1);
    expect(state().hasChanges).toBe(false);

    await run('handleInputChange', 'residentialCity', 'Irene');
    expect(await run('handleSave')).toBe(true);

    expect(sent()).toMatchObject({ residentialCity: 'Irene', [list]: before });
    expect(state().profileData[list]).toEqual(before);
    // "Add" is off while an entry is open, so the set has to be empty again.
    expect(state()[openSet].size).toBe(0);
    expect(state().hasChanges).toBe(false);
  });

  it("stays open, and is not stored, when another entry's Save stores the profile", async () => {
    const { run, state, last } = await open();
    await run(`add${name}`, 'passport');
    const id = last(list);
    await run('handleInputChange', 'residentialCity', 'Irene');
    await run('editSelfEmployed');
    await run('handleInputChange', 'selfEmployedIndustry', 'Retail');
    await run('handleInputChange', 'selfEmployedDescription', 'A shop');
    expect(await run('saveSelfEmployed')).toBe(true);

    expect(sent()).toMatchObject({ residentialCity: 'Irene', [list]: before });
    expect(last(list)).toBe(id);
    expect(state()[openSet].has(id)).toBe(true);
    expect(state().hasChanges).toBe(false);
  });

  it('stays open when the record is loaded again behind it', async () => {
    const { run, state, last, rerender } = await open();
    await run(`add${name}`, 'passport');
    const id = last(list);
    fetchQuery.mockResolvedValue({ ...stored, residentialCity: 'Changed by the client' });
    rerender({ client: { ...client } });
    await waitFor(() => expect(state().profileData.residentialCity).toBe('Changed by the client'));

    expect(last(list)).toBe(id);
    expect(state().hasChanges).toBe(false);
    await run('closeEmptyForms');
    expect(state().profileData[list]).toEqual(before);
    expect(state()[openSet].size).toBe(0);
    expect(state().hasChanges).toBe(false);
  });
});

it('has "Save changes" ask for what an open entry still lacks', async () => {
  const { run, state, last } = await open();
  await run('addFamilyMember');
  const id = last('familyMembers');
  await run('updateFamilyMember', id, { fullName: 'Sam Lee' });
  expect(await run('handleSave')).toBe(false);
  expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Full Name and Relationship/));
  expect(updateClientProfile).not.toHaveBeenCalled();
  expect(state().familyMembersInEditMode.has(id)).toBe(true);

  await run('updateFamilyMember', id, { relationship: 'Spouse' });
  expect(await run('handleSave')).toBe(true);
  expect(sent().familyMembers).toMatchObject([{ fullName: 'Sam Lee', relationship: 'Spouse' }]);
  expect(state().hasChanges).toBe(false);
});

it('asks nothing about a stored entry that is not open, whatever it lacks', async () => {
  const { run } = await open({ ...stored, assets: [{ id: 'imported', value: 5 }] });
  await run('handleInputChange', 'residentialCity', 'Irene');
  expect(await run('handleSave')).toBe(true);
  expect(toast.error).not.toHaveBeenCalled();
});

it('does not say that a client has a condition because "Add condition" was pressed', async () => {
  const { run, state, last } = await open();
  await run('addChronicCondition');
  expect(state().profileData.hasChronicConditions).toBe(true);
  await run('handleInputChange', 'residentialCity', 'Irene');
  await run('updateAsset', 'car', { value: 1 });
  expect(await run('saveAsset', 'car')).toBe(true);
  expect(sent().hasChronicConditions).toBeUndefined();
  // The form is still open, and is stored with its answer once it is filled in.
  await run('updateChronicCondition', last('chronicConditions'), { conditionName: 'Asthma' });
  expect(await run('saveChronicCondition', last('chronicConditions'))).toBe(true);
  expect(sent()).toMatchObject({
    hasChronicConditions: true,
    chronicConditions: [{ conditionName: 'Asthma' }],
  });
  expect(state().hasChanges).toBe(false);
});

it.each(['saved', 'cancelled'])(
  'keeps a "No" that was answered while an empty condition stood open, once that is %s',
  async (then) => {
    const { run, state, last } = await open({ ...stored, hasChronicConditions: true });
    await run('addChronicCondition');
    await run('handleInputChange', 'hasChronicConditions', false);
    expect(state().hasChanges).toBe(true);
    if (then === 'cancelled') {
      await run('cancelEditChronicCondition', last('chronicConditions'));
      expect(state().profileData.hasChronicConditions).toBe(false);
    }
    expect(await run('handleSave')).toBe(true);
    expect(sent()).toMatchObject({ hasChronicConditions: false, chronicConditions: [] });
    expect(state().profileData.hasChronicConditions).toBe(false);
  },
);

it("takes the client's own newer entries over behind an empty form", async () => {
  const { run, state, last } = await open();
  await run('addAsset');
  const newer = [CAR, { ...CAR, id: 'boat', name: 'Boat' }];
  fetchClientProfile.mockResolvedValue({ success: true, data: { ...stored, assets: newer } });
  await run('handleInputChange', 'residentialCity', 'Irene');
  await run('editSelfEmployed');
  await run('handleInputChange', 'selfEmployedIndustry', 'Retail');
  await run('handleInputChange', 'selfEmployedDescription', 'A shop');
  await run('saveSelfEmployed');

  expect(sent().assets).toEqual(newer);
  expect(state().profileData.assets).toMatchObject([...newer, { id: last('assets'), name: '' }]);
  expect(state().hasChanges).toBe(false);
});
