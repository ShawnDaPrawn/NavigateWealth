/** The PDF Decryptor with files that other programs locked, read back after the download. */
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { readPdfPages } from '@/test/pdfText';
import { lockedFile, PASSWORD } from '@/utils/pdf/__tests__/lockedFiles';
import { PdfDecryptTool } from '../PdfDecryptTool';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
const saveFile = vi.fn<(file: Blob, name: string) => void>();
vi.mock('@/utils/platform/saveFile', () => ({
  saveFile: (file: Blob, name: string) => saveFile(file, name),
}));

const asFile = (name: Parameters<typeof lockedFile>[0], type = 'application/pdf') =>
  new File([lockedFile(name)], 'Statement.pdf', { type });

function open(file: File) {
  const { container } = render(<PdfDecryptTool />);
  const field = container.querySelector<HTMLInputElement>('input[type=file]')!;
  fireEvent.change(field, { target: { files: [file] } });
}

const type = (value: string) =>
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value } });
const decrypt = () => fireEvent.click(screen.getByRole('button', { name: 'Decrypt PDF' }));
const problem = async () => (await screen.findByRole('alert')).textContent;

beforeEach(() => vi.clearAllMocks());

it('hands over an unlocked copy of a file that needs its password', async () => {
  open(asFile('aes-256-packed'));
  type(PASSWORD);
  decrypt();
  await screen.findByText('PDF unlocked successfully');

  fireEvent.click(screen.getByRole('button', { name: 'Download unlocked PDF' }));
  const [copy, name] = saveFile.mock.calls[0];
  expect(name).toBe('unlocked_Statement.pdf');
  expect(copy.type).toBe('application/pdf');
  // pdf.js opens it without being asked for a password.
  expect(await readPdfPages(await copy.arrayBuffer())).toEqual(['Made-up statement 2026']);

  fireEvent.click(screen.getByRole('button', { name: 'Decrypt another file' }));
  expect(screen.getByText('Click to upload PDF')).toBeTruthy();
  expect((screen.getByLabelText('Current password') as HTMLInputElement).value).toBe('');
});

it('lifts the restrictions of a file that opens without a password', async () => {
  open(asFile('rc4-128-restricted'));
  decrypt();
  expect(await screen.findByText('PDF unlocked successfully')).toBeTruthy();
});

it('says what is in the way, and only while it is', async () => {
  open(asFile('aes-128-packed'));
  decrypt();
  expect(await problem()).toBe('This file does not open without its password. Enter it above.');

  type('something else');
  expect(screen.queryByRole('alert')).toBeNull();
  decrypt();
  expect(await problem()).toBe('This password does not open the file.');
  const field = screen.getByLabelText('Current password');
  expect(field.getAttribute('aria-invalid')).toBe('true');

  type(PASSWORD);
  expect(field.getAttribute('aria-invalid')).toBeNull();
  // The Enter key does what the button does.
  fireEvent.submit(field);
  expect(await screen.findByText('PDF unlocked successfully')).toBeTruthy();
});

it('says so when there is nothing to unlock, or nothing to read', async () => {
  open(asFile('not-locked'));
  decrypt();
  expect(await problem()).toBe('This file has no password and no restrictions.');

  fireEvent.click(screen.getByRole('button', { name: 'Remove this file' }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(document.querySelector('input[type=file]')!, {
    target: { files: [new File(['a letter'], 'letter.pdf', { type: 'application/pdf' })] },
  });
  decrypt();
  expect(await problem()).toBe('This file is damaged, or it is not a PDF.');
});

it('takes a PDF whose type the device does not know, and no file that is too large', async () => {
  const large = asFile('rc4-40');
  Object.defineProperty(large, 'size', { value: 51 * 1024 * 1024 });
  open(large);
  expect(toast.error).toHaveBeenCalledWith('This file is larger than 50 MB');
  expect(screen.getByText('Click to upload PDF')).toBeTruthy();

  fireEvent.change(document.querySelector('input[type=file]')!, {
    target: { files: [asFile('rc4-40', '')] },
  });
  await waitFor(() => expect(screen.getByText('Statement.pdf')).toBeTruthy());
  expect(screen.getByText('2 KB')).toBeTruthy();
});
