/** Zip & Encrypt with real archives: what it hands over is opened again here. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BlobReader, BlobWriter, TextWriter, ZipReader } from '@zip.js/zip.js';
import { toast } from 'sonner';
import { ZipEncryptTool } from '../ZipEncryptTool';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
// jsdom's own Blob does not take in what zip.js writes. Node's does, as a browser's.
vi.hoisted(async () => {
  const { Blob, File } = await import('node:buffer');
  Object.assign(globalThis, { Blob, File });
});

const PASSWORD = '8506155012089';
const archives = new Map<string, Blob>();

beforeEach(() => {
  vi.clearAllMocks();
  archives.clear();
  URL.createObjectURL = vi.fn((archive) => {
    const address = `blob:${archives.size}`;
    archives.set(address, archive as Blob);
    return address;
  });
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

const file = (name: string, text = name) => new File([text], name);
const add = (...files: File[]) =>
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files } });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function make() {
  type('Encryption Password', PASSWORD);
  fireEvent.click(screen.getByRole('button', { name: 'Generate Encrypted Zip' }));
  const link = await screen.findByRole('link', { name: 'Download Zip' });
  return {
    name: link.getAttribute('download'),
    archive: archives.get(link.getAttribute('href')!)!,
  };
}

/** What is in an archive: each file by its path, with its text. */
async function contents(archive: Blob, password?: string) {
  const found: Record<string, string> = {};
  for (const entry of await new ZipReader(new BlobReader(archive), { password }).getEntries()) {
    if (entry.directory) continue;
    expect(entry.encrypted).toBe(!!password);
    found[entry.filename] = await entry.getData(new TextWriter());
  }
  return found;
}

function chooseCustomFolder(name: string) {
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  fireEvent.click(screen.getByRole('option', { name: 'Other' }));
  type('Custom Folder Name', name);
}

it('keeps two files of one name, each locked with the password', async () => {
  render(<ZipEncryptTool />);
  add(file('ID.pdf', 'hers'), file('Notes'));
  add(file('id.PDF', 'his'), file('Notes', 'more'));
  const { name, archive } = await make();
  expect(name).toBe('secure-archive.zip');
  expect(await contents(archive, PASSWORD)).toEqual({
    'Compliance/ID.pdf': 'hers',
    'Compliance/Notes': 'Notes',
    // Windows takes "ID.pdf" and "id.PDF" for one file.
    'Compliance/id (2).PDF': 'his',
    'Compliance/Notes (2)': 'more',
  });
  await expect(contents(archive, 'something else')).rejects.toThrow();
});

it('gives files and folders names that Windows can unpack', async () => {
  Element.prototype.scrollIntoView ??= () => undefined;
  render(<ZipEncryptTool />);
  chooseCustomFolder(' "*? ');
  add(file('Quote.pdf'));
  expect(toast.error).toHaveBeenCalledWith('Please enter a name for the custom folder');

  type('Custom Folder Name', 'Client / "ID" files.');
  add(file('Quote: 3 | 4?.pdf'));
  expect(toast.success).toHaveBeenCalledWith('1 file added to "Client - ID files"');
  const { archive } = await make();
  expect(Object.keys(await contents(archive, PASSWORD))).toEqual([
    'Client - ID files/Quote- 3 - 4.pdf',
  ]);
});

it('wraps a whole folder: one password, and everything inside opens', async () => {
  render(<ZipEncryptTool />);
  add(file('ID.pdf', 'hers'), file('ID.pdf', 'his'));
  type('Archive Name', 'Jacobs / Nkosi');
  fireEvent.click(screen.getByRole('radio', { name: /Entire Folder/ }));
  const { name, archive } = await make();
  expect(name).toBe('Jacobs - Nkosi.zip');

  const [inner, ...others] = await new ZipReader(new BlobReader(archive), {
    password: PASSWORD,
  }).getEntries();
  expect(others).toEqual([]);
  expect(inner.filename).toBe('Jacobs - Nkosi_content.zip');
  expect(inner.encrypted).toBe(true);
  if (inner.directory) throw new Error('A file was expected');
  expect(await contents(await inner.getData(new BlobWriter()))).toEqual({
    'Compliance/ID.pdf': 'hers',
    'Compliance/ID (2).pdf': 'his',
  });
});

it('offers no archive from before the files were changed', async () => {
  render(<ZipEncryptTool />);
  add(file('ID.pdf'), file('Bank statement.pdf'));
  await make();

  fireEvent.click(screen.getByRole('button', { name: 'Remove Bank statement.pdf' }));
  expect(screen.queryByRole('link', { name: 'Download Zip' })).toBeNull();
  expect(Object.keys(await contents((await make()).archive, PASSWORD))).toEqual([
    'Compliance/ID.pdf',
  ]);

  add(file('Payslip.pdf'));
  expect(screen.queryByRole('link', { name: 'Download Zip' })).toBeNull();
  expect(Object.keys(await contents((await make()).archive, PASSWORD))).toEqual([
    'Compliance/ID.pdf',
    'Compliance/Payslip.pdf',
  ]);
});

it('says when an archive could not be made, and lets one try again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(<ZipEncryptTool />);
  const moved = file('Moved away.pdf');
  // What a browser answers for a file that was moved after it was chosen.
  const gone = () => {
    throw new DOMException('A requested file could not be found.', 'NotFoundError');
  };
  Object.assign(moved, { arrayBuffer: gone, slice: gone, stream: gone });
  add(moved, file('ID.pdf'));
  type('Encryption Password', PASSWORD);
  fireEvent.click(screen.getByRole('button', { name: 'Generate Encrypted Zip' }));
  await vi.waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'The archive could not be made. Add the files again and try once more.',
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Remove Moved away.pdf' }));
  expect(Object.keys(await contents((await make()).archive, PASSWORD))).toEqual([
    'Compliance/ID.pdf',
  ]);
});
