/**
 * Cancel on a profile entry puts it back as it was before Edit was pressed.
 *
 * It used to close the editor and keep every change, so a bank account number
 * a client had cancelled was still stored by the next "Save changes".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createAsset, createBankAccount, createFamilyMember } from '../../profileHandlers';
import { useProfileManager } from '../useProfileManager';

const { api, getSession } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn() },
  getSession: vi.fn(),
}));

vi.mock('@/utils/auth/authService', () => ({ getSession }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/utils/logger', () => ({ logger: { debug: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const account = {
  ...createBankAccount(),
  id: 'primary',
  bankName: 'FNB',
  accountHolderName: 'Test Client',
  accountNumber: '1111111111',
  branchCode: '250655',
};
const member = {
  ...createFamilyMember(),
  id: 'child',
  fullName: 'Test Child',
  relationship: 'child',
};
const car = {
  ...createAsset(),
  id: 'car',
  type: 'Vehicle',
  name: 'Car',
  ownershipType: 'Sole',
  value: 120000,
};
const passport = {
  id: 'passport',
  type: 'passport',
  number: 'A0000001',
  countryOfIssue: 'South Africa',
  expiryDate: '2030-01-31',
  fileName: 'passport.pdf',
  fileUrl: 'client-1/passport.pdf',
  isVerified: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  getSession.mockResolvedValue({ access_token: 'session', user: { id: 'client-1' } });
  api.post.mockResolvedValue({ success: true });
});

async function loadProfile() {
  api.get.mockResolvedValue({
    success: true,
    data: {
      employmentStatus: 'self-employed',
      selfEmployedCompanyName: 'Test Traders',
      selfEmployedIndustry: 'Retail',
      selfEmployedDescription: 'A shop',
      bankAccounts: [account],
      familyMembers: [member],
      assets: [car],
      identityDocuments: [passport],
    },
  });
  const { result } = renderHook(() => useProfileManager({ updateUser: vi.fn() }));
  await waitFor(() => expect(result.current.initialLoading).toBe(false));
  return result;
}

describe('cancelling an edit on the profile', () => {
  it('puts a bank account back and leaves nothing to save', async () => {
    const result = await loadProfile();
    act(() => result.current.editBankAccount('primary'));
    act(() => result.current.updateBankAccount('primary', { accountNumber: '2222222222' }));
    act(() => result.current.cancelEditBankAccount('primary'));

    expect(result.current.profileData.bankAccounts).toEqual([account]);
    expect(result.current.bankAccountsInEditMode.size).toBe(0);
    expect(result.current.isDirty).toBe(false);
    await act(async () => {
      expect(await result.current.handleSave()).toBe(true);
    });
    expect(api.post).not.toHaveBeenCalled();
  });

  it('does not delete a saved entry whose fields were cleared before Cancel', async () => {
    const result = await loadProfile();
    act(() => result.current.editFamilyMember('child'));
    act(() => result.current.updateFamilyMember('child', { fullName: '', relationship: '' }));
    act(() => result.current.cancelEditFamilyMember('child'));

    expect(result.current.profileData.familyMembers).toEqual([member]);
  });

  it('goes back to the last item saved on screen, not to the first one loaded', async () => {
    const result = await loadProfile();
    act(() => result.current.editFamilyMember('child'));
    act(() => result.current.updateFamilyMember('child', { fullName: 'Second Name' }));
    act(() => result.current.saveFamilyMember('child'));
    act(() => result.current.editFamilyMember('child'));
    act(() => result.current.updateFamilyMember('child', { fullName: 'Third Name' }));
    act(() => result.current.cancelEditFamilyMember('child'));

    expect(result.current.profileData.familyMembers[0].fullName).toBe('Second Name');
  });

  it('goes back to what the page saved when the entry was still open', async () => {
    const result = await loadProfile();
    act(() => result.current.editAsset('car'));
    act(() => result.current.updateAsset('car', { value: 90000 }));
    await act(async () => {
      expect(await result.current.handleSave()).toBe(true);
    });
    act(() => result.current.updateAsset('car', { value: 1 }));
    act(() => result.current.cancelEditAsset('car'));

    expect(result.current.profileData.assets[0].value).toBe(90000);
    expect(result.current.isDirty).toBe(false);
  });

  it('puts an identity document back, with the file it had', async () => {
    const result = await loadProfile();
    act(() => result.current.editIdentityDocument('passport'));
    act(() =>
      result.current.updateIdentityDocument('passport', {
        number: '',
        fileName: undefined,
        fileUrl: undefined,
      }),
    );
    act(() => result.current.cancelEditIdentityDocument('passport'));

    expect(result.current.profileData.identityDocuments).toEqual([passport]);
    expect(result.current.identityDocsInEditMode.size).toBe(0);
    expect(result.current.isDirty).toBe(false);
  });

  it('puts self-employment details back', async () => {
    const result = await loadProfile();
    act(() => result.current.editSelfEmployed());
    act(() => {
      result.current.handleInputChange('selfEmployedCompanyName', 'Wrong name');
      result.current.handleInputChange('selfEmployedDescription', 'Wrong description');
    });
    act(() => result.current.cancelEditSelfEmployed());

    expect(result.current.profileData).toMatchObject({
      selfEmployedCompanyName: 'Test Traders',
      selfEmployedIndustry: 'Retail',
      selfEmployedDescription: 'A shop',
    });
    expect(result.current.isDirty).toBe(false);
  });
});

describe('cancelling an entry that was only just added', () => {
  // The only bank account has no Delete button, so a blank one left behind
  // could not be taken away again, and the next save stored it.
  it('takes a blank bank account away again', async () => {
    const result = await loadProfile();
    act(() => result.current.addBankAccount());
    const added = result.current.profileData.bankAccounts[1].id;
    act(() => result.current.cancelEditBankAccount(added));

    expect(result.current.profileData.bankAccounts).toEqual([account]);
    expect(result.current.isDirty).toBe(false);
  });

  it('keeps one that was partly filled in, so it can be corrected', async () => {
    const result = await loadProfile();
    act(() => result.current.addBankAccount());
    const added = result.current.profileData.bankAccounts[1].id;
    act(() => result.current.updateBankAccount(added, { accountNumber: '3333333333' }));
    act(() => result.current.cancelEditBankAccount(added));

    expect(result.current.profileData.bankAccounts).toHaveLength(2);
  });
});

describe('a file that is still being stored', () => {
  const file = new File(['scan'], 'new.pdf', { type: 'application/pdf' });

  it('is not put on an entry after Cancel', async () => {
    const finish: Array<(answer: object) => void> = [];
    const result = await loadProfile();
    api.post.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
    act(() => {
      result.current.editIdentityDocument('passport');
      result.current.editBankAccount('primary');
    });
    act(() => {
      const target = { files: [file] } as unknown as HTMLInputElement;
      void result.current.handleDocumentUpload('passport', {
        target,
      } as React.ChangeEvent<HTMLInputElement>);
      void result.current.handleProofOfBankUpload('primary', file);
    });
    expect(finish).toHaveLength(2);
    act(() => {
      result.current.cancelEditIdentityDocument('passport');
      result.current.cancelEditBankAccount('primary');
    });
    await act(async () =>
      finish.forEach((answer) => answer({ success: true, path: 'client-1/1_new.pdf' })),
    );

    expect(result.current.profileData.identityDocuments).toEqual([passport]);
    expect(result.current.profileData.bankAccounts).toEqual([account]);
    expect(result.current.isDirty).toBe(false);
  });
});
