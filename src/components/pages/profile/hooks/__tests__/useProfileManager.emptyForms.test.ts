/**
 * A form that "Add" opened on the client's own profile is not part of the
 * profile until somebody fills it in, and not stored half filled in.
 *
 * "Add family member" followed by "Save changes" used to store a person without
 * a name, whom the adviser's page then listed and counted.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { useProfileManager } from '../useProfileManager';

const { api, getSession } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn() },
  getSession: vi.fn(),
}));

vi.mock('@/utils/auth/authService', () => ({ getSession }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/utils/logger', () => ({ logger: { debug: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const child = { id: 'child', fullName: 'Test Child', relationship: 'child' };

beforeEach(() => {
  vi.resetAllMocks();
  getSession.mockResolvedValue({ access_token: 'session', user: { id: 'client-1' } });
  api.post.mockResolvedValue({ success: true });
});

async function openProfile(data: object = { familyMembers: [child] }) {
  api.get.mockResolvedValue({ success: true, data });
  const { result } = renderHook(() => useProfileManager({ updateUser: vi.fn() }));
  await waitFor(() => expect(result.current.initialLoading).toBe(false));
  const save = async () => {
    let saved = false;
    await act(async () => {
      saved = await result.current.handleSave();
    });
    return saved;
  };
  return { result, save };
}
const sent = () => api.post.mock.lastCall?.[1].data as Record<string, unknown[]>;

describe('a form that "Add" opened', () => {
  it.each([
    ['bankAccounts', 'addBankAccount', 'bankAccountsInEditMode'],
    ['familyMembers', 'addFamilyMember', 'familyMembersInEditMode'],
    ['assets', 'addAsset', 'assetsInEditMode'],
    ['liabilities', 'addLiability', 'liabilitiesInEditMode'],
    ['chronicConditions', 'addChronicCondition', 'chronicConditionsInEditMode'],
    ['employers', 'addEmployer', 'employersInEditMode'],
    ['identityDocuments', 'addIdentityDocument', 'identityDocsInEditMode'],
  ] as const)('is not stored for %s while nobody has filled it in', async (list, add, open) => {
    const { result, save } = await openProfile({});
    act(() => (result.current[add] as (type?: string) => void)('passport'));
    expect(result.current.profileData[list]).toHaveLength(1);
    expect(result.current.isDirty).toBe(false);

    act(() => result.current.handleInputChange('phoneNumber', '0820000000'));
    expect(await save()).toBe(true);

    expect(sent()).toEqual({ phoneNumber: '0820000000' });
    // Still there to be filled in, like every entry that was open.
    expect(result.current.profileData[list]).toHaveLength(1);
    expect(result.current[open].size).toBe(1);
    expect(result.current.isDirty).toBe(false);
  });

  it('is left out of the first save of a client without a stored profile', async () => {
    api.get.mockRejectedValue(
      Object.assign(new Error('Profile not found'), { statusCode: 404, name: 'APIError' }),
    );
    const { result } = renderHook(() => useProfileManager({ updateUser: vi.fn() }));
    await waitFor(() => expect(result.current.initialLoading).toBe(false));
    act(() => result.current.addFamilyMember());
    expect(result.current.isDirty).toBe(false);
    act(() => result.current.handleInputChange('firstName', 'Test'));
    await act(async () => {
      expect(await result.current.handleSave()).toBe(true);
    });
    expect(sent()).toMatchObject({ firstName: 'Test', familyMembers: [] });
  });

  it('is asked to be completed when it was filled in only in part', async () => {
    const { result, save } = await openProfile();
    act(() => result.current.addFamilyMember());
    const { id } = result.current.profileData.familyMembers[1];
    act(() => result.current.updateFamilyMember(id, { fullName: 'Sam Lee' }));
    expect(result.current.isDirty).toBe(true);
    expect(await save()).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Full Name and Relationship/));
    expect(api.post).not.toHaveBeenCalled();

    act(() => result.current.updateFamilyMember(id, { relationship: 'spouse' }));
    expect(await save()).toBe(true);
    expect(sent().familyMembers).toMatchObject([child, { id, fullName: 'Sam Lee' }]);
    expect(result.current.isDirty).toBe(false);
  });
});

it('asks nothing about a stored entry that is not open, whatever it lacks', async () => {
  const { result, save } = await openProfile({ assets: [{ id: 'imported', value: 5 }] });
  act(() => result.current.handleInputChange('phoneNumber', '0820000000'));
  expect(await save()).toBe(true);
  expect(toast.error).not.toHaveBeenCalled();
});

it('removes a nameless entry that was stored before', async () => {
  const { result, save } = await openProfile({ familyMembers: [child, { id: 'blank' }] });
  expect(result.current.profileData.familyMembers).toHaveLength(2);
  expect(result.current.isDirty).toBe(false);
  act(() => result.current.removeFamilyMember('blank'));
  expect(await save()).toBe(true);
  expect(sent()).toEqual({ familyMembers: [child] });
});

it('stores the number of an ID before its scan is at hand', async () => {
  const { result, save } = await openProfile({});
  act(() => result.current.addIdentityDocument('national-id'));
  const { id } = result.current.profileData.identityDocuments[0];
  act(() => result.current.updateIdentityDocument(id, { number: '0001015000084' }));
  expect(await save()).toBe(true);
  expect(sent().identityDocuments).toMatchObject([{ number: '0001015000084' }]);
});

it('does not close an identity document that says nothing', async () => {
  const { result } = await openProfile({});
  act(() => result.current.addIdentityDocument('passport'));
  const { id } = result.current.profileData.identityDocuments[0];
  act(() => result.current.saveIdentityDocument(id));
  expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/document number or upload/));
  expect(result.current.identityDocsInEditMode.has(id)).toBe(true);
});
