/**
 * A client's scanned estate documents: what an adviser sees, sends, opens and
 * deletes. Only the server is replaced.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { EstateDocumentsSection } from '../components/EstateDocumentsSection';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const base = '/estate-planning-fna/estate-docs/client-1';
const will = {
  id: 'doc-1',
  clientId: 'client-1',
  title: 'Signed will',
  documentType: 'last_will_scanned',
  notes: '',
  fileName: 'will.pdf',
  fileSize: 2048,
  signingDate: '2025-03-14',
  uploadedAt: '2025-04-03T10:00:00Z',
};
const deed = { ...will, id: 'doc-2', title: 'Family trust deed', fileName: 'deed.pdf' };
const scan = new File(['sample'], 'will.pdf', { type: 'application/pdf' });

const show = () =>
  render(
    <EstateDocumentsSection
      clientId="client-1"
      clientName="Test Client"
      defaultDocumentType="last_will_scanned"
    />,
  );
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('loading the documents', () => {
  it('says so when they could not be loaded, and fetches them on "Try again"', async () => {
    api.get
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ success: true, data: [will] });
    show();

    expect(await screen.findByText('Unable to load estate documents')).toBeTruthy();
    expect(screen.queryByText('No Estate Documents')).toBeNull();
    expect(screen.queryByText('Upload First Document')).toBeNull();

    press('Try again');
    expect(await screen.findByRole('row', { name: /Signed will/ })).toBeTruthy();
    expect(screen.queryByText('Unable to load estate documents')).toBeNull();
  });

  it('offers the first upload to a client who has no documents', async () => {
    api.get.mockResolvedValueOnce({ success: true, data: [] });
    show();
    expect(await screen.findByText('No Estate Documents')).toBeTruthy();
    expect(screen.getByText('Upload First Document')).toBeTruthy();
  });
});

describe('uploading a document', () => {
  it('keeps what was filled in when it fails, and sends all of it the second time', async () => {
    api.get.mockResolvedValueOnce({ success: true, data: [] });
    api.post
      .mockRejectedValueOnce(new Error('Storage unavailable'))
      .mockResolvedValueOnce({ success: true, data: will });
    show();
    fireEvent.click(await screen.findByText('Upload First Document'));
    const form = within(screen.getByRole('dialog'));
    const send = form.getByRole<HTMLButtonElement>('button', { name: 'Upload Document' });
    const fill = (field: Element, value: string) => fireEvent.change(field, { target: { value } });
    fill(form.getByPlaceholderText(/Last Will/), 'Signed will');
    fill(form.getByPlaceholderText(/relevant notes/), 'Original in the safe');
    fill(document.querySelector('input[type=date]')!, '2025-03-14');
    expect(send.disabled).toBe(true);
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [scan] } });

    fireEvent.click(send);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Storage unavailable'));
    expect(form.getByText('will.pdf')).toBeTruthy();

    fireEvent.click(send);
    const row = await screen.findByRole('row', { name: /Signed will/ });
    expect(within(row).getByText('14 Mar 2025')).toBeTruthy();
    expect(within(row).getByText('2.0 KB')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    const [route, body] = api.post.mock.lastCall as [string, FormData];
    expect(route).toBe(`${base}/upload`);
    expect(Object.fromEntries(body.entries())).toEqual({
      documentType: 'last_will_scanned',
      title: 'Signed will',
      notes: 'Original in the safe',
      signingDate: '2025-03-14',
      file: scan,
    });
  });
});

describe('opening a document', () => {
  const link = 'https://files.example.invalid/will.pdf';

  async function pressDownload() {
    const tab = { opener: window, closed: false, close: vi.fn(), location: { replace: vi.fn() } };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    show();
    const row = await screen.findByRole('row', { name: /Signed will/ });
    fireEvent.click(within(row).getAllByRole('button')[0]);
    return { tab, open };
  }

  it('opens the tab with the press itself, because a browser blocks a later one', async () => {
    let answer!: (value: unknown) => void;
    api.get
      .mockResolvedValueOnce({ success: true, data: [will] })
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { tab, open } = await pressDownload();
    expect(open).toHaveBeenCalledOnce();

    await act(async () => answer({ success: true, url: link }));
    expect(tab.location.replace).toHaveBeenCalledExactlyOnceWith(link);
    expect(api.get).toHaveBeenLastCalledWith(`${base}/doc-1/download`);
  });

  it('closes that tab and says so when the server gives no link', async () => {
    api.get
      .mockResolvedValueOnce({ success: true, data: [will] })
      .mockResolvedValueOnce({ success: true });
    const { tab } = await pressDownload();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to download document'));
    expect(tab.close).toHaveBeenCalledOnce();
  });
});

it('deletes only the document that was confirmed, and keeps it when that fails', async () => {
  api.get.mockResolvedValueOnce({ success: true, data: [will, deed] });
  api.delete.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ success: true });
  show();
  await screen.findByText('Signed will');

  press('Delete Signed will');
  press('Cancel');
  expect(api.delete).not.toHaveBeenCalled();

  press('Delete Signed will');
  press('Delete');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to delete document'));
  expect(screen.getByText('Signed will')).toBeTruthy();

  press('Delete Signed will');
  press('Delete');
  await waitFor(() => expect(screen.queryByText('Signed will')).toBeNull());
  expect(api.delete).toHaveBeenLastCalledWith(`${base}/doc-1`);
  expect(screen.getByText('Family trust deed')).toBeTruthy();
});
