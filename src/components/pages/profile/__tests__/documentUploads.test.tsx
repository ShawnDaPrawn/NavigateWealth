/**
 * The files a client puts on their own profile: a copy of an identity document
 * and proof of a bank account. The page and its hook are real; only the API is
 * replaced.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { ProfilePage } from '../../ProfilePage';
import { createBankAccount } from '../profileHandlers';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'client-1' }, updateUser: vi.fn() }),
}));
vi.mock('@/utils/auth/authService', () => ({
  getSession: async () => ({ user: { id: 'client-1' }, access_token: 'test-token' }),
}));
vi.mock('../../portfolio/hooks', () => ({ usePortfolioSummary: () => ({}) }));
vi.mock('@/utils/api/client', () => ({ api: { get, post } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const passport = {
  id: 'passport-1',
  type: 'passport',
  number: 'A0000001',
  countryOfIssue: 'South Africa',
  expiryDate: '2030-01-31',
  isVerified: false,
};
const account = {
  ...createBankAccount(),
  id: 'account-1',
  bankName: 'FNB',
  accountHolderName: 'Test Client',
  accountNumber: '1111111111',
  accountType: 'savings',
  branchCode: '250655',
};
const pdf = (name: string) => new File(['copy'], name, { type: 'application/pdf' });
const fileInput = () => document.querySelector<HTMLInputElement>('input[type=file]')!;
/** The page's own button, at the top: the place to choose a file can be a button too. */
const saveButton = () =>
  screen.getAllByRole<HTMLButtonElement>('button', { name: /^(Save changes|Uploading)$/ })[0];

beforeEach(() => vi.resetAllMocks());

/** Open one tab of the profile with its only entry in edit mode. */
async function edit(tab: string, saved: Record<string, unknown>) {
  get.mockResolvedValue({ success: true, data: { firstName: 'Alex', ...saved } });
  const router = createMemoryRouter([{ path: '/', element: <ProfilePage /> }], {
    initialEntries: [`/?tab=${tab}`],
  });
  render(<RouterProvider router={router} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
}

/** As in a browser: the file an input already holds is no change, and its list is live. */
function choose(input: HTMLInputElement, file: File) {
  const path = `C:\\fakepath\\${file.name}`;
  if (input.value === path) return;
  let value = path;
  let files = [file];
  Object.defineProperty(input, 'files', { configurable: true, get: () => files });
  Object.defineProperty(input, 'value', {
    configurable: true,
    get: () => value,
    set: (next: string) => {
      value = next;
      files = [];
    },
  });
  fireEvent.change(input);
}

/** Press "Save changes" and return what was sent. */
async function saveChanges() {
  post.mockClear();
  post.mockResolvedValueOnce({ success: true });
  fireEvent.click(saveButton());
  await waitFor(() => expect(post).toHaveBeenCalledOnce());
  const [route, body] = post.mock.lastCall as [string, { data: Record<string, unknown> }];
  expect(route).toBe('/profile/personal-info');
  return body.data;
}

describe('a copy of an identity document', () => {
  it('can be chosen again after it failed to upload', async () => {
    await edit('identity', { identityDocuments: [passport] });
    post.mockRejectedValueOnce(new Error('Offline'));
    choose(fileInput(), pdf('passport.pdf'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());

    post.mockResolvedValueOnce({ success: true, path: 'client-1/1_passport.pdf' });
    choose(fileInput(), pdf('passport.pdf'));
    expect(await screen.findByText('passport.pdf')).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('is on the profile before the profile can be saved', async () => {
    await edit('identity', { identityDocuments: [passport] });
    let stored!: (answer: unknown) => void;
    post.mockReturnValueOnce(new Promise((resolve) => (stored = resolve)));
    choose(fileInput(), pdf('passport.pdf'));
    await act(async () => {});
    expect(saveButton().disabled).toBe(true);
    // On the button at the top, and where the file was chosen.
    expect(screen.getAllByText('Uploading')).toHaveLength(2);

    await act(async () => stored({ success: true, path: 'client-1/1_passport.pdf' }));
    expect((await saveChanges()).identityDocuments).toEqual([
      expect.objectContaining({
        id: 'passport-1',
        fileName: 'passport.pdf',
        fileUrl: 'client-1/1_passport.pdf',
      }),
    ]);
  });

  it('leaves nothing behind when it is removed', async () => {
    const stored = { fileName: 'old.pdf', fileSize: 2048, fileUrl: 'client-1/old.pdf' };
    await edit('identity', {
      identityDocuments: [{ ...passport, ...stored, uploadDate: '2026-01-05', isVerified: true }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    const [saved] = (await saveChanges()).identityDocuments as Record<string, unknown>[];
    expect(saved.number).toBe('A0000001');
    expect([saved.fileName, saved.fileUrl].filter(Boolean)).toEqual([]);
    expect(saved.isVerified).toBe(false);
  });

  it.each([
    ['a file over 5 MB', 5 * 1024 * 1024 + 1, 'application/pdf', /less than 5MB/],
    ['a Word document', 10, 'application/msword', /PDF, JPG, or PNG/],
  ])('refuses %s, with the reason, and sends nothing', async (_what, size, type, reason) => {
    await edit('identity', { identityDocuments: [passport] });
    choose(fileInput(), new File([new Uint8Array(size)], 'copy', { type }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(reason)));
    expect(post).not.toHaveBeenCalled();
  });
});

describe('proof of a bank account', () => {
  it('can be chosen again after it failed to upload, and is saved with the account', async () => {
    await edit('banking', { bankAccounts: [account] });
    post.mockRejectedValueOnce(new Error('Offline'));
    choose(fileInput(), pdf('proof.pdf'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());

    let stored!: (answer: unknown) => void;
    post.mockReturnValueOnce(new Promise((resolve) => (stored = resolve)));
    choose(fileInput(), pdf('proof.pdf'));
    await act(async () => {});
    expect(saveButton().disabled).toBe(true);
    await act(async () => stored({ success: true, path: 'client-1/2_proof.pdf' }));

    expect(await screen.findByText('proof.pdf')).toBeTruthy();
    expect((await saveChanges()).bankAccounts).toEqual([
      expect.objectContaining({
        id: 'account-1',
        proofOfBankDocument: 'client-1/2_proof.pdf',
        proofOfBankFileName: 'proof.pdf',
      }),
    ]);
  });
});
