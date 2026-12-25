/**
 * needsPasswordToOpen — the line between "encrypted" and "locked".
 *
 * The fixtures are synthetic one-line PDFs. OpenAI was checked live with the
 * same three shapes on 2026-12-11: it read the plain and owner-password-only
 * files and rejected the password-to-open one as "badly formatted or
 * corrupted". The check has to draw the line in the same place.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/pdf-password.test.ts
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { needsPasswordToOpen, type PdfJsLoader } from '../pdf-password.ts';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pdf-password');

const fixture = (name: string): ArrayBuffer => {
  const bytes = readFileSync(join(FIXTURES, name));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

// The real pdfjs, from node_modules, standing in for the npm: import Deno uses.
const realPdfJs: PdfJsLoader = async () =>
  // deno-lint-ignore no-explicit-any
  (await import('pdfjs-dist/legacy/build/pdf.mjs')) as any;

describe('needsPasswordToOpen', () => {
  it('opens a plain PDF', async () => {
    expect(await needsPasswordToOpen(fixture('plain.pdf'), realPdfJs)).toBe(false);
  });

  it('opens a PDF encrypted with only an owner password, which the model can read', async () => {
    // The trap: it IS encrypted. Skipping these would leave readable provider
    // statements unread.
    expect(await needsPasswordToOpen(fixture('owner-password-only.pdf'), realPdfJs)).toBe(false);
  });

  it('flags a PDF that needs a password to open', async () => {
    expect(await needsPasswordToOpen(fixture('password-to-open.pdf'), realPdfJs)).toBe(true);
  });

  it('leaves the caller its bytes intact', async () => {
    // pdfjs may take ownership of the buffer it is handed; the summariser
    // still has to send these bytes afterwards.
    const bytes = fixture('plain.pdf');
    const before = bytes.byteLength;
    await needsPasswordToOpen(bytes, realPdfJs);
    expect(bytes.byteLength).toBe(before);
  });

  it('fails open when the file is not a PDF it can parse', async () => {
    const junk = new TextEncoder().encode('not a pdf').buffer;
    expect(await needsPasswordToOpen(junk, realPdfJs)).toBe(false);
  });

  it('fails open when the library cannot be loaded', async () => {
    const broken: PdfJsLoader = async () => {
      throw new Error('module not found');
    };
    expect(await needsPasswordToOpen(fixture('password-to-open.pdf'), broken)).toBe(false);
  });
});

it('keeps a readable document available if the reader fails during cleanup', async () => {
  const destroy = async () => {
    throw new Error('reader closed');
  };
  const load: PdfJsLoader = async () => ({
    getDocument: () => ({ promise: Promise.resolve({ destroy }) }),
  });
  expect(await needsPasswordToOpen(fixture('plain.pdf'), load)).toBe(false);
});
