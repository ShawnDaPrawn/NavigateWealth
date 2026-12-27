import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { useClientProfile } from '../useClientProfile';
import type { Client } from '../../types';

const mockFetchQuery = vi.fn();
const mockSetQueryData = vi.fn();
const mockInvalidateQueries = vi.fn();
const mockQueryClient = {
  fetchQuery: mockFetchQuery,
  setQueryData: mockSetQueryData,
  invalidateQueries: mockInvalidateQueries,
};

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => mockQueryClient,
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const { upload } = vi.hoisted(() => ({ upload: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ api: { post: upload } }));

const mockUpdateClientProfile = vi.fn();
const mockFetchClientProfile = vi.fn();

vi.mock('../../api', () => ({
  clientApi: {
    updateClientProfile: (...args: unknown[]) => mockUpdateClientProfile(...args),
    fetchClientProfile: (...args: unknown[]) => mockFetchClientProfile(...args),
  },
  getClientProfileQueryOptions: (userId: string) => ({
    queryKey: ['client-profile', userId],
    queryFn: () => mockFetchClientProfile(userId),
  }),
}));

vi.mock('../queryKeys', () => ({
  clientKeys: {
    lists: () => ['clients'],
    detail: (id: string) => ['clients', id],
  },
}));

const MINIMAL_CLIENT: Client = {
  id: 'user-001',
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane.doe@example.com',
  preferredName: 'Jane',
  createdAt: '2024-01-01T00:00:00Z',
  applicationStatus: 'active',
  deleted: false,
  suspended: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockUpdateClientProfile.mockReset().mockResolvedValue(undefined);
  // fetchQuery resolves to null (no stored profile) → triggers fallback
  mockFetchQuery.mockResolvedValue(null);
});

describe('residence evidence for the selected client', () => {
  const file = new File(['data'], 'lease.pdf', { type: 'application/pdf' });
  function chooseProof(selected: File = file) {
    const input = document.createElement('input');
    input.type = 'file';
    Object.defineProperty(input, 'files', { value: [selected] });
    return { target: input, currentTarget: input } as React.ChangeEvent<HTMLInputElement>;
  }

  it('keeps the client’s newer proof and email when an adviser saves an unrelated edit', async () => {
    const newer = {
      email: 'new@example.com',
      proofOfResidencePath: 'user-001/new.pdf',
      proofOfResidenceFileName: 'new.pdf',
      proofOfResidenceUploaded: true,
    };
    mockFetchQuery.mockResolvedValueOnce({
      ...newer,
      email: 'old@example.com',
      proofOfResidencePath: 'user-001/old.pdf',
      proofOfResidenceFileName: 'old.pdf',
    });
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.profileData.email).toBe('old@example.com'));
    mockFetchClientProfile.mockResolvedValueOnce({ success: true, data: newer });
    act(() => result.current.actions.handleInputChange('residentialCity', 'Irene'));
    await act(async () => {
      expect(await result.current.actions.handleSave()).toBe(true);
    });
    const sent = mockUpdateClientProfile.mock.calls[0][1];
    expect(sent.residentialCity).toBe('Irene');
    expect({ ...newer, ...sent }).toMatchObject(newer);
    expect(result.current.state.profileData).toMatchObject(newer);
    expect(result.current.state.hasChanges).toBe(false);
  });

  it('submits bytes to the client folder and includes only the returned path and file metadata on save', async () => {
    mockFetchQuery.mockResolvedValue({ firstName: 'Jane' });
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    upload.mockResolvedValueOnce({ success: true, path: 'user-001/123_lease.pdf' });
    await act(async () => {
      await result.current.actions.handleProofOfResidenceUpload(chooseProof());
    });
    expect(upload).toHaveBeenCalledWith(
      '/profile/upload',
      expect.any(FormData),
      expect.any(Object),
    );
    const body = upload.mock.calls[0][1] as FormData;
    expect(body.get('file')).toBe(file);
    expect(body.get('userId')).toBe('user-001');
    await act(async () => {
      expect(await result.current.actions.handleSave()).toBe(true);
    });
    expect(mockUpdateClientProfile).toHaveBeenCalledWith(
      'user-001',
      expect.objectContaining({
        proofOfResidenceUploaded: true,
        proofOfResidencePath: 'user-001/123_lease.pdf',
        proofOfResidenceFileName: 'lease.pdf',
      }),
    );
  });

  it('aborts an upload on client switch and ignores a late response', async () => {
    mockFetchQuery.mockResolvedValueOnce({
      firstName: 'Jane',
      proofOfResidenceUploaded: true,
      proofOfResidencePath: 'user-001/old.pdf',
      proofOfResidenceFileName: 'old.pdf',
    });
    const first = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() =>
      expect(first.result.current.state.profileData.proofOfResidenceUploaded).toBe(true),
    );
    let complete!: (value: unknown) => void;
    upload.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    act(() => {
      void first.result.current.actions.handleProofOfResidenceUpload(chooseProof());
    });
    expect(first.result.current.state.saving).toBe(true);
    expect(await first.result.current.actions.handleSave()).toBe(false);
    expect(mockUpdateClientProfile).not.toHaveBeenCalled();

    // ClientDrawer keys the viewer by client ID, so a new selection remounts it.
    first.unmount();
    expect(upload.mock.calls[0][2].signal.aborted).toBe(true);
    const next = { ...MINIMAL_CLIENT, id: 'user-002', firstName: 'John' };
    const { result } = renderHook(() => useClientProfile(next));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    await act(async () => {
      complete({ success: true, path: 'user-001/123_lease.pdf' });
    });
    expect(result.current.state.profileData.firstName).toBe('John');
    expect(result.current.state.profileData.proofOfResidenceUploaded).toBe(false);
    expect(result.current.state.profileData.proofOfResidencePath).toBeUndefined();
    expect(result.current.state.profileData.proofOfResidenceFileName).toBeUndefined();
    expect(result.current.state.hasChanges).toBe(false);
  });

  it.each([
    { success: false, path: 'user-001/123_new.pdf' },
    { success: true, path: 'user-002/123_new.pdf' },
    { success: true, path: 'user-001/' },
    { success: true },
  ])('retains the existing proof after an invalid upload receipt %j', async (receipt) => {
    const current = {
      proofOfResidenceUploaded: true,
      proofOfResidencePath: 'user-001/old.pdf',
      proofOfResidenceFileName: 'old.pdf',
    };
    mockFetchQuery.mockResolvedValue(current);
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    upload.mockResolvedValueOnce(receipt);
    await act(async () => {
      await result.current.actions.handleProofOfResidenceUpload(chooseProof());
    });
    expect(result.current.state.profileData).toMatchObject(current);
    expect(result.current.state.hasChanges).toBe(false);
    expect(result.current.state.saving).toBe(false);
  });

  it('blocks oversized and unsupported proof files before uploading', async () => {
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    const oversized = new File(['bill'], 'bill.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversized, 'size', { value: 5 * 1024 * 1024 + 1 });
    await act(async () => {
      await result.current.actions.handleProofOfResidenceUpload(chooseProof(oversized));
      await result.current.actions.handleProofOfResidenceUpload(
        chooseProof(new File(['invoice'], 'bill.pdf', { type: 'text/plain' })),
      );
    });
    expect(upload).not.toHaveBeenCalled();
    expect(result.current.state.hasChanges).toBe(false);
  });

  it('discards a pending replacement without reattaching a late response', async () => {
    mockFetchQuery.mockResolvedValue({
      proofOfResidenceUploaded: true,
      proofOfResidencePath: 'user-001/old.pdf',
    });
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    let complete!: (value: unknown) => void;
    upload.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    act(() => {
      void result.current.actions.handleProofOfResidenceUpload(chooseProof());
    });
    act(() => result.current.actions.handleDiscard());
    expect(upload.mock.calls[0][2].signal.aborted).toBe(true);
    await act(async () => {
      complete({ success: true, path: 'user-001/123_lease.pdf' });
    });
    expect(result.current.state.profileData.proofOfResidencePath).toBe('user-001/old.pdf');
    expect(result.current.state.hasChanges).toBe(false);
  });
});

describe('a KYC document and a proof of bank for the selected client', () => {
  const file = new File(['the scanned page'], 'scan.pdf', { type: 'application/pdf' });

  async function openProfile() {
    mockFetchQuery.mockResolvedValue({
      identityDocuments: [{ id: 'doc-1', type: 'national-id', number: 'test-id' }],
      bankAccounts: [{ id: 'bank-1', bankName: 'Example Bank' }],
    });
    const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    const pickBoth = () =>
      act(async () => {
        const event = {
          target: { files: [file] },
        } as unknown as React.ChangeEvent<HTMLInputElement>;
        await result.current.actions.handleDocumentUpload('doc-1', event);
        await result.current.actions.handleProofOfBankUpload('bank-1', file);
      });
    return { result, pickBoth };
  }

  // The page kept a link into the adviser's own browser, or the file itself,
  // which the server drops. Both were shown as uploaded, and both were lost.
  it('sends each file to storage and saves where it was put', async () => {
    const { result, pickBoth } = await openProfile();
    upload
      .mockResolvedValueOnce({ success: true, path: 'user-001/1_scan.pdf' })
      .mockResolvedValueOnce({ success: true, path: 'user-001/2_scan.pdf' });
    await pickBoth();
    expect(upload).toHaveBeenCalledTimes(2);
    for (const [route, body] of upload.mock.calls) {
      expect(route).toBe('/profile/upload');
      expect(body.get('file')).toBe(file);
      expect(body.get('userId')).toBe('user-001');
    }
    await act(async () => {
      expect(await result.current.actions.handleSave()).toBe(true);
    });
    expect(mockUpdateClientProfile.mock.calls[0][1]).toMatchObject({
      identityDocuments: [{ id: 'doc-1', fileName: 'scan.pdf', fileUrl: 'user-001/1_scan.pdf' }],
      bankAccounts: [
        {
          id: 'bank-1',
          proofOfBankFileName: 'scan.pdf',
          proofOfBankDocument: 'user-001/2_scan.pdf',
        },
      ],
    });
  });

  it('records nothing when a file is not stored, and keeps it to send again', async () => {
    const { result, pickBoth } = await openProfile();
    upload.mockRejectedValue(new Error('Storage unavailable'));
    await pickBoth();
    expect(toast.error).toHaveBeenCalledTimes(2);
    expect(toast.success).not.toHaveBeenCalled();
    expect(result.current.state.hasChanges).toBe(false);
    expect(Object.keys(result.current.state.unstoredFiles)).toEqual(['doc-1', 'bank-1']);

    upload.mockResolvedValue({ success: true, path: 'user-001/1_scan.pdf' });
    await act(async () => result.current.state.unstoredFiles['doc-1'].retry());
    expect(upload.mock.lastCall?.[1].get('file')).toBe(file);
    expect(result.current.state.profileData.identityDocuments[0]).toMatchObject({
      fileName: 'scan.pdf',
      fileUrl: 'user-001/1_scan.pdf',
    });
    expect(Object.keys(result.current.state.unstoredFiles)).toEqual(['bank-1']);
  });

  it('does not close a row as saved while its file is still on its way', async () => {
    const { result } = await openProfile();
    upload.mockReturnValue(new Promise(() => {}));
    act(() => result.current.actions.editBankAccount('bank-1'));
    act(() => void result.current.actions.handleProofOfBankUpload('bank-1', file));
    await act(async () => {
      expect(await result.current.actions.saveBankAccount('bank-1')).toBe(false);
    });
    expect(result.current.state.bankAccountsInEditMode.has('bank-1')).toBe(true);
    expect(toast.error).toHaveBeenCalledWith(
      'A file is still uploading. Save again when it has finished.',
    );
  });
});

it('blocks saving fallback data when the saved client profile could not be read', async () => {
  mockFetchQuery.mockRejectedValueOnce(new Error('Offline'));
  mockUpdateClientProfile.mockResolvedValueOnce(undefined);
  const { result } = renderHook(() => useClientProfile(MINIMAL_CLIENT));
  await waitFor(() => expect(result.current.state.error).toBe('Offline'));
  act(() => result.current.actions.handleInputChange('firstName', 'Alex'));
  await act(async () => {
    expect(await result.current.actions.handleSave()).toBe(false);
  });
  expect(mockUpdateClientProfile).not.toHaveBeenCalled();
  expect(mockSetQueryData).not.toHaveBeenCalled();
});
