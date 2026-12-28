import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { createAsset, createBankAccount, createLiability } from '../../profileHandlers';
import { useProfileManager } from '../useProfileManager';

const { api, getSession } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn() },
  getSession: vi.fn(),
}));

vi.mock('@/utils/auth/authService', () => ({ getSession }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/utils/logger', () => ({ logger: { debug: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockUpdateUser = vi.fn();
const DEFAULT_INPUT = {
  userEmail: 'test@example.com',
  userFirstName: 'Alice',
  userLastName: 'Smith',
  updateUser: mockUpdateUser,
};

beforeEach(() => {
  vi.resetAllMocks();
  getSession.mockResolvedValue({ access_token: 'session', user: { id: 'client-1' } });
  api.post.mockResolvedValue({ success: true });
});

describe('useProfileManager with a saved client profile', () => {
  const account = {
    ...createBankAccount(),
    id: 'primary',
    bankName: 'FNB',
    accountHolderName: 'Alice Smith',
    accountNumber: '0123456789',
    accountType: 'savings',
    branchCode: '250655',
  };

  async function loadProfile() {
    api.get.mockResolvedValue({
      success: true,
      data: {
        grossIncome: 10000,
        netIncome: 8000,
        netAnnualIncome: 95000,
        bankAccounts: [account],
        assets: [{ ...createAsset(), id: 'car', value: 120000 }],
        liabilities: [{ ...createLiability(), id: 'loan', outstandingBalance: 80000 }],
      },
    });
    const { result } = renderHook(() => useProfileManager(DEFAULT_INPUT));
    await waitFor(() => expect(result.current.initialLoading).toBe(false));
    return result;
  }

  it('fills missing annual income from monthly income without replacing a recorded annual amount', async () => {
    const result = await loadProfile();
    expect(api.get).toHaveBeenCalledWith(
      '/profile/personal-info?key=user_profile%3Aclient-1%3Apersonal_info',
    );
    expect(result.current.profileData).toMatchObject({
      grossAnnualIncome: 120000,
      netAnnualIncome: 95000,
      identityDocuments: [],
      bankAccounts: [account],
    });
    expect(result.current.isDirty).toBe(false);
  });

  it('keeps an unlisted bank in edit mode until its custom details are complete', async () => {
    const result = await loadProfile();
    act(() => {
      result.current.editBankAccount('primary');
      result.current.updateBankAccount('primary', {
        bankName: 'Other',
        customBankName: 'Local Mutual',
      });
    });
    act(() => result.current.saveBankAccount('primary'));
    expect(result.current.bankAccountsInEditMode.has('primary')).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/custom branch code/i));
    act(() => result.current.updateBankAccount('primary', { customBranchCode: '654321' }));
    act(() => result.current.saveBankAccount('primary'));
    expect(result.current.bankAccountsInEditMode.has('primary')).toBe(false);
  });

  it('restores net worth, edit modes and pending deletes when changes are discarded', async () => {
    const result = await loadProfile();
    act(() => {
      result.current.editAsset('car');
      result.current.updateAsset('car', { value: 50000 });
      result.current.confirmDeleteLiability('loan');
    });
    expect(result.current.netWorth).toBe(-30000);
    expect(result.current.isDirty).toBe(true);
    expect(result.current.liabilityToDelete).toBe('loan');
    act(() => result.current.handleDiscard());
    expect(result.current.netWorth).toBe(40000);
    expect(result.current.assetsInEditMode.size).toBe(0);
    expect(result.current.liabilityToDelete).toBeNull();
    expect(result.current.isDirty).toBe(false);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('sends only changed fields, strips inline documents, and skips an unchanged second save', async () => {
    const result = await loadProfile();
    act(() => {
      result.current.handleInputChange('firstName', 'Alex');
      result.current.updateBankAccount('primary', {
        accountNumber: '000001',
        proofOfBankDocument: 'data:application/pdf;base64,AAAA',
      });
    });
    await act(async () => {
      expect(await result.current.handleSave()).toBe(true);
    });
    expect(result.current.isDirty).toBe(false);
    expect(mockUpdateUser).toHaveBeenCalledWith({
      firstName: 'Alex',
      lastName: 'Smith',
      email: 'test@example.com',
    });
    await act(async () => {
      expect(await result.current.handleSave()).toBe(true);
    });
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/profile/personal-info', {
      key: 'user_profile:client-1:personal_info',
      mode: 'merge',
      data: { firstName: 'Alex', bankAccounts: [{ ...account, accountNumber: '000001' }] },
    });
  });

  it('does not send a second identity update when only the address changes', async () => {
    const result = await loadProfile();
    act(() => result.current.handleInputChange('residentialCity', 'Cape Town'));
    // The first part of an address brings its country, in a field the client sees.
    expect(result.current.profileData.residentialCountry).toBe('South Africa');
    await act(async () => {
      expect(await result.current.handleSave()).toBe(true);
    });
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/profile/personal-info', {
      key: 'user_profile:client-1:personal_info',
      mode: 'merge',
      data: { residentialCity: 'Cape Town', residentialCountry: 'South Africa' },
    });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('records what used to be chosen in advance, once the client chooses it', async () => {
    const result = await loadProfile();
    expect(result.current.profileData.maritalStatus).toBe('');
    act(() => {
      result.current.handleInputChange('maritalStatus', 'single');
      result.current.handleInputChange('employmentStatus', 'employed');
      result.current.handleInputChange('hasChronicConditions', false);
    });
    await act(async () => {
      expect(await result.current.handleSave()).toBe(true);
    });
    expect(api.post).toHaveBeenCalledExactlyOnceWith(
      '/profile/personal-info',
      expect.objectContaining({
        data: {
          maritalStatus: 'single',
          employmentStatus: 'employed',
          hasChronicConditions: false,
        },
      }),
    );
  });

  it('keeps unsaved changes after a failed write and retries the same patch', async () => {
    const result = await loadProfile();
    api.post.mockRejectedValueOnce(new Error('Offline'));
    act(() => result.current.handleInputChange('lastName', 'Lee'));
    await act(async () => {
      expect(await result.current.handleSave()).toBe(false);
    });
    expect(toast.error).toHaveBeenCalledWith('Failed to save: Offline');
    expect(result.current.isDirty).toBe(true);
    expect(result.current.isLoading).toBe(false);
    expect(mockUpdateUser).not.toHaveBeenCalled();
    await act(async () => {
      expect(await result.current.handleSave()).toBe(true);
    });
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post.mock.calls[1]).toEqual(api.post.mock.calls[0]);
    expect(api.post).toHaveBeenLastCalledWith('/profile/personal-info', {
      key: 'user_profile:client-1:personal_info',
      mode: 'merge',
      data: { lastName: 'Lee' },
    });
    expect(result.current.isDirty).toBe(false);
    expect(mockUpdateUser).toHaveBeenCalledOnce();
  });
});

it('blocks writing profile defaults after a transient read failure', async () => {
  const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    api.get.mockRejectedValueOnce(
      Object.assign(new Error('Server unavailable'), { statusCode: 503 }),
    );
    const { result } = renderHook(() => useProfileManager(DEFAULT_INPUT));
    await waitFor(() => expect(result.current.initialLoading).toBe(false));
    act(() => result.current.handleInputChange('firstName', 'Alex'));
    await act(async () => {
      expect(await result.current.handleSave()).toBe(false);
    });
    expect(api.post).not.toHaveBeenCalled();
    expect(mockUpdateUser).not.toHaveBeenCalled();
  } finally {
    logger.mockRestore();
  }
});

it('allows first save when the profile endpoint confirms no record exists', async () => {
  api.get.mockRejectedValueOnce(Object.assign(new Error('Profile not found'), { statusCode: 404 }));
  const { result } = renderHook(() => useProfileManager(DEFAULT_INPUT));
  await waitFor(() => expect(result.current.initialLoading).toBe(false));
  act(() => result.current.handleInputChange('firstName', 'Alex'));
  await act(async () => {
    expect(await result.current.handleSave()).toBe(true);
  });
  expect(api.post).toHaveBeenCalledWith('/profile/personal-info', {
    key: 'user_profile:client-1:personal_info',
    mode: 'merge',
    data: expect.objectContaining({ firstName: 'Alex' }),
  });
});

it('warns about unsaved work on a profile that has no record yet, and can discard it', async () => {
  api.get.mockRejectedValueOnce(Object.assign(new Error('Profile not found'), { statusCode: 404 }));
  const { result } = renderHook(() => useProfileManager(DEFAULT_INPUT));
  await waitFor(() => expect(result.current.initialLoading).toBe(false));
  expect(result.current.isDirty).toBe(false);

  act(() => result.current.handleInputChange('residentialCity', 'Cape Town'));
  expect(result.current.isDirty).toBe(true);

  act(() => result.current.handleDiscard());
  expect(result.current.profileData).toMatchObject({ residentialCity: '', firstName: 'Alice' });
  expect(result.current.isDirty).toBe(false);
});
