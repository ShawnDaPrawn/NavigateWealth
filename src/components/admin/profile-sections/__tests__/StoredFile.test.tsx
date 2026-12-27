/**
 * A KYC document was shown as uploaded when only the adviser's own browser had
 * the file. Its card now opens what is in storage, or says that nothing is.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IdentitySection } from '../IdentitySection';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../../utils/api/client', () => ({ api: { get } }));

type Props = Parameters<typeof IdentitySection>[0];

function showDocument(fileUrl: string, extra: Partial<Props> = {}) {
  const document = { id: 'doc-1', type: 'utility-bill', fileName: 'my bill.pdf', fileUrl };
  const props = {
    profileData: { identityDocuments: [document] },
    identityDocsInEditMode: new Set<string>(),
    identityDocToDelete: null,
    userId: 'client-1',
    ...extra,
  };
  render(<IdentitySection {...(props as Props)} />);
}

afterEach(() => vi.restoreAllMocks());

it('opens and downloads the stored file through a link made for this record', async () => {
  const tab = { closed: false, close: vi.fn(), location: { replace: vi.fn() } };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  get.mockResolvedValue({ url: 'https://storage.example.invalid/1_bill.pdf?token=t' });
  showDocument('client-1/1_bill.pdf');

  fireEvent.click(screen.getByRole('button', { name: 'View' }));
  await waitFor(() => expect(tab.location.replace).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await waitFor(() => expect(tab.location.replace).toHaveBeenCalledTimes(2));

  expect(get.mock.calls).toEqual(Array(2).fill(['/profile/stored-file/client-1/doc-1']));
  expect(tab.location.replace.mock.calls.flat()).toEqual([
    'https://storage.example.invalid/1_bill.pdf?token=t',
    'https://storage.example.invalid/1_bill.pdf?token=t&download=my%20bill.pdf',
  ]);
});

it.each(['blob:https://example.invalid/1', ''])(
  'says a document recorded as "%s" was not stored, and offers no link',
  (fileUrl) => {
    showDocument(fileUrl);
    expect(screen.getByText('The file was not stored. Upload it again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'View' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
  },
);

it('offers to send a file again that was not stored', () => {
  const retry = vi.fn();
  showDocument('', {
    identityDocsInEditMode: new Set(['doc-1']),
    unstoredFiles: { 'doc-1': { name: 'new bill.pdf', retry } },
  });
  expect(screen.getByRole('alert').textContent).toContain('new bill.pdf was not stored.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});
