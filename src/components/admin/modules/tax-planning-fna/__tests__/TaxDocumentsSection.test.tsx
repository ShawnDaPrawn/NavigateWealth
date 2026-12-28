import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { TaxDocumentsSection } from '../components/TaxDocumentsSection';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
const base = '/tax-planning-fna/tax-docs/client-1';
const certificate = {
  id: 'doc-1',
  title: 'Pay certificate',
  documentType: 'irp5',
  fileName: 'income.pdf',
  fileSize: 2048,
  uploadedAt: '2025-04-03T10:00:00Z',
  taxYear: '2024',
};
const show = () => render(<TaxDocumentsSection clientId="client-1" clientName="Jade" />);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

async function select(index: number, name: string) {
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  try {
    fireEvent.keyDown(screen.getAllByRole('combobox')[index], { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
  } finally {
    Element.prototype.scrollIntoView = original;
  }
}

it('retains a failed upload for retry and displays the newly saved certificate', async () => {
  const year = new Date().getFullYear() - 1;
  api.get.mockResolvedValueOnce({ success: true });
  api.post
    .mockRejectedValueOnce(new Error('Storage unavailable'))
    .mockResolvedValueOnce({ success: true, data: { ...certificate, taxYear: String(year) } });
  show();
  fireEvent.click(await screen.findByText('Upload First Document'));
  const form = within(screen.getByRole('dialog'));
  const submit = form.getByRole<HTMLButtonElement>('button', { name: 'Upload Document' });
  expect(submit.disabled).toBe(true);
  await select(0, 'IRP5 Certificate');
  await select(1, year + '/' + (year + 1));
  const enter = (field: RegExp, value: string) =>
    fireEvent.change(form.getByPlaceholderText(field), { target: { value } });
  enter(/ABC Employer/, certificate.title);
  enter(/Any relevant notes/, 'Reissued');
  const file = new File(['sample'], 'income.pdf', { type: 'application/pdf' });
  const attach = () =>
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } });
  attach();
  click('Remove');
  expect(submit.disabled).toBe(true);
  attach();
  fireEvent.click(submit);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Storage unavailable'));
  expect(form.getByText(file.name)).toBeTruthy();
  fireEvent.click(submit);
  await screen.findByText(certificate.title);
  expect(api.post).toHaveBeenLastCalledWith(base + '/upload', expect.any(FormData));
  const body: FormData = api.post.mock.calls[1][1];
  expect(Object.fromEntries(body.entries())).toEqual({
    documentType: 'irp5',
    title: certificate.title,
    taxYear: String(year),
    notes: 'Reissued',
    file,
  });
  expect(screen.getByText('2.0 KB')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('opens only a successful signed download and deletes only the confirmed document', async () => {
  const legacy = { id: 'doc-2', title: 'Other return', documentType: 'legacy', fileSize: 2097152 };
  const other = { ...certificate, ...legacy, taxYear: '' };
  api.get
    .mockResolvedValueOnce({ success: true, data: [certificate, other] })
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ success: true, url: 'https://example.test/signed' });
  const tab = { opener: window, closed: false, close: vi.fn(), location: { replace: vi.fn() } };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  show();
  const row = await screen.findByRole('row', { name: /Pay certificate/ });
  expect(within(row).getByText('2024/2025')).toBeTruthy();
  expect(screen.getByText('2.00 MB')).toBeTruthy();
  const [download, remove] = within(row).getAllByRole('button');
  fireEvent.click(download);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to download document'));
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(tab.close).toHaveBeenCalledOnce();
  fireEvent.click(download);
  await waitFor(() =>
    expect(tab.location.replace).toHaveBeenCalledWith('https://example.test/signed'),
  );
  expect(api.get).toHaveBeenLastCalledWith(base + '/doc-1/download');

  fireEvent.click(remove);
  click('Cancel');
  expect(api.delete).not.toHaveBeenCalled();
  fireEvent.click(remove);
  click('Delete');
  await waitFor(() => expect(screen.queryByText(certificate.title)).toBeNull());
  expect(api.delete).toHaveBeenCalledWith(base + '/doc-1');
  expect(screen.getByText(other.title)).toBeTruthy();
});

it('says so when the documents could not be loaded, and fetches them on "Try again"', async () => {
  api.get
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ success: true, data: [certificate] });
  show();
  expect(await screen.findByText('Unable to load tax documents')).toBeTruthy();
  expect(screen.queryByText('Upload First Document')).toBeNull();
  click('Try again');
  expect(await screen.findByRole('row', { name: /Pay certificate/ })).toBeTruthy();
});
