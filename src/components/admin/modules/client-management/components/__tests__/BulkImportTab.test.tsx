import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { BulkImportTab } from '../BulkImportTab';

const { post, toast } = vi.hoisted(() => ({
  post: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/utils/api/client', () => ({ api: { post } }));
vi.mock('sonner', () => ({ toast }));

// Deliberately use reordered columns, a zero balance and an unrelated column.
// Exercise the real spreadsheet parser and file reader on both sides.
const columns = [
  ' Email address ',
  'FIRST NAME',
  'Last Name',
  'Cellphone Number',
  'Gross Monthly Income',
  'Private notes',
];
const row = ['alex@example.test', ' Alex ', 'Smith', '0820000000', 0, 'do not import'];
const client = {
  firstName: 'Alex',
  lastName: 'Smith',
  emailAddress: row[0],
  cellphoneNumber: row[3],
  grossMonthlyIncome: '0',
};
function spreadsheet(...rows: (string | number)[][]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([columns, ...rows]), 'Clients');
  return new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'clients.xlsx');
}

function upload(file: File) {
  fireEvent.change(screen.getByLabelText('Spreadsheet to import'), { target: { files: [file] } });
}

function captureDownloads() {
  const blobs: Blob[] = [];
  const revokeObjectURL = vi.fn();
  vi.stubGlobal(
    'URL',
    Object.assign(class extends URL {}, {
      createObjectURL: (blob: Blob) => {
        blobs.push(blob);
        return 'blob:test';
      },
      revokeObjectURL,
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  return async () => {
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
    const reader = new FileReader();
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blobs[0]);
    });
    return XLSX.read(new Uint8Array(buffer), { type: 'array' });
  };
}

const onSuccess = vi.fn();
const onClose = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  render(
    <MemoryRouter>
      <BulkImportTab onSuccess={onSuccess} onClose={onClose} />
    </MemoryRouter>,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('client spreadsheet import', () => {
  it('generates a reusable template with required contact columns and separate guidance', async () => {
    const read = captureDownloads();
    fireEvent.click(screen.getByRole('button', { name: 'Download template' }));
    const book = await read();
    expect(book.SheetNames).toEqual(['Client Data', 'Instructions']);
    const [header] = XLSX.utils.sheet_to_json(book.Sheets['Client Data'], { header: 1 });
    expect(header).toEqual(
      expect.arrayContaining(['First Name', 'Last Name', 'Email Address', 'Cellphone Number']),
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps only valid client rows and never links shared mailboxes by default', async () => {
    upload(spreadsheet(row, [], ['invalid', 'Jamie', 'Jones', '0820000001']));
    const submit = await screen.findByRole('button', { name: 'Import 1 client' });
    expect(screen.getByText(/invalid email format/i)).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /need fixing/i }), { button: 0 });
    expect(screen.queryByText('alex@example.test')).toBeNull();
    expect(screen.getByText('invalid')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    post.mockResolvedValueOnce({
      total: 1,
      succeeded: 0,
      failed: 0,
      results: [{ row: 2, email: row[0], name: 'Alex Smith', status: 'skipped' }],
    });
    fireEvent.click(submit);
    expect(await screen.findByText(/email already in use/i)).toBeTruthy();
    expect(post).toHaveBeenCalledExactlyOnceWith('/admin/onboarding/bulk-add', {
      clients: [client],
      linkDuplicateEmails: false,
    });
    expect(onSuccess).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Import more' }));
    expect(screen.queryByRole('button', { name: 'Import 1 client' })).toBeNull();
  });

  it('exports separate delivery and sign-in emails and the reason for each failure', async () => {
    const read = captureDownloads();
    const linked = 'alex+family@example.test';
    upload(spreadsheet(row, ['jamie@example.test', 'Jamie', 'Jones', '0820000001']));
    const submit = await screen.findByRole('button', { name: 'Import 2 clients' });
    fireEvent.click(screen.getByRole('checkbox', { name: /link rows/i }));
    post.mockResolvedValueOnce({
      total: 2,
      succeeded: 1,
      failed: 1,
      results: [
        {
          row: 2,
          email: row[0],
          name: 'Alex Smith',
          status: 'success',
          applicationNumber: 'APP-42',
          signInEmail: linked,
        },
        {
          row: 3,
          email: 'jamie@example.test',
          name: 'Jamie Jones',
          status: 'failed',
          error: 'Duplicate ID number',
        },
      ],
    });
    fireEvent.click(submit);
    expect(await screen.findByText('Duplicate ID number')).toBeTruthy();
    expect(post).toHaveBeenCalledWith(
      '/admin/onboarding/bulk-add',
      expect.objectContaining({ linkDuplicateEmails: true }),
    );
    expect(screen.getByText('linked: ' + linked)).toBeTruthy();
    expect(onSuccess).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Download .xlsx' }));
    const result = await read();
    expect(XLSX.utils.sheet_to_json(result.Sheets['Import results'])).toMatchObject([
      {
        Row: 2,
        Result: 'Imported',
        Email: row[0],
        'Sign-in email': linked,
        'Application number': 'APP-42',
      },
      { Row: 3, Result: 'Failed', Reason: 'Duplicate ID number' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps a failed import available for retry and clears an invalid replacement', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    post.mockRejectedValueOnce(new Error('Onboarding unavailable'));
    upload(spreadsheet(row));
    const submit = await screen.findByRole('button', { name: 'Import 1 client' });
    fireEvent.click(submit);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Onboarding unavailable'));
    expect(submit.hasAttribute('disabled')).toBe(false);
    upload(spreadsheet());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('no data rows')),
    );
    expect(screen.queryByRole('button', { name: 'Import 1 client' })).toBeNull();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('disables import when every row needs attention and supports clearing the file', async () => {
    upload(spreadsheet(['', '', '', '', '0']));
    const submit = await screen.findByRole('button', { name: 'Import 0 clients' });
    expect(submit.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/first name is required/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove file' }));
    expect(screen.queryByText('clients.xlsx')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('rejects non-spreadsheets and oversized files before parsing', async () => {
    upload(new File(['bad'], 'clients.txt'));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Excel file'));
    const file = new File([], 'clients.xlsx');
    Object.defineProperty(file, 'size', { value: 20 * 1024 * 1024 + 1 });
    upload(file);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('20 MB')));
    expect(post).not.toHaveBeenCalled();
  });
});
