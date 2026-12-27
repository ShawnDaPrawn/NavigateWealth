/**
 * A document's own name in a header. A name with a long dash or a curly
 * apostrophe made `new Response` throw, so that document could not be
 * downloaded at all.
 */
import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attachmentHeader, plainFileName, signedCopyName } from '../file-name-header.ts';
import { buildMimeMessage } from '../email-transport-ses.ts';

/** What a browser saves the file as: the exact name where there is one. */
function savedAs(header: string) {
  const exact = /filename\*=UTF-8''(\S+)/.exec(header);
  return exact ? decodeURIComponent(exact[1]) : /filename="([^"]*)"/.exec(header)![1];
}

describe('attachmentHeader', () => {
  it('leaves a plain name as it is', () => {
    expect(attachmentHeader('Mandate 2026 (v1.2).pdf')).toBe(
      'attachment; filename="Mandate 2026 (v1.2).pdf"',
    );
  });

  it.each([
    ['Thandi’s mandate – 2026.pdf', "Thandi's mandate - 2026.pdf"],
    ['Opsomming voor môre.pdf', 'Opsomming voor more.pdf'],
    ['契約書.pdf', '___.pdf'],
    ['50% off*.pdf', '50% off*.pdf'],
  ])('can send %s, with a plain name for programs that need one', (name, plain) => {
    const header = attachmentHeader(name);
    expect(() => new Response('', { headers: { 'Content-Disposition': header } })).not.toThrow();
    expect(header).toContain(`filename="${plain}"`);
    expect(savedAs(header)).toBe(name);
  });

  it('lets no name end the value or the header', () => {
    expect(attachmentHeader('a"; filename="b.exe\r\nX-Evil: 1\\c.pdf')).toBe(
      'attachment; filename="a ; filename= b.exe X-Evil: 1 c.pdf"',
    );
    expect(attachmentHeader('half \ud83d emoji.pdf')).toBe(
      'attachment; filename="half   emoji.pdf"',
    );
  });

  it('is the only place that writes a stored name into a header', () => {
    const own = globSync('src/supabase/functions/**/*.{ts,tsx}').filter(
      (file) =>
        !/__tests__|file-name-header/.test(file) &&
        /disposition[^\n]*filename="?\$\{/i.test(readFileSync(file, 'utf8')),
    );
    expect(own).toEqual([]);
  });

  it('gives a file without a name a plain one', () => {
    expect(attachmentHeader('  ')).toBe('attachment; filename="document"');
    expect(plainFileName(undefined, 'file')).toBe('file');
  });
});

describe('signedCopyName', () => {
  it.each([
    ['Mandate.pdf', 'Mandate_signed.pdf'],
    ['MANDATE.PDF', 'MANDATE_signed.pdf'],
    ['a.pdf form.pdf', 'a.pdf form_signed.pdf'],
    ['Mandate', 'Mandate_signed.pdf'],
    [undefined, 'signed_document.pdf'],
  ])('of %s', (original, name) => expect(signedCopyName(original)).toBe(name));
});

it('writes the name of an email attachment the same way, and only a real kind of file', () => {
  const mime = buildMimeMessage({
    from: { email: 'practice@example.test' },
    to: 'thandi@example.test',
    subject: 'Your documents',
    html: '<p>Hello</p>',
    text: 'Hello',
    attachments: [
      { content: 'QQ==', filename: 'Thandi’s will.pdf', type: 'application/pdf' },
      { content: 'QQ==', filename: 'notes.txt', type: 'text/plain\r\nBcc: x@example.test' },
    ],
  });
  expect(mime).toContain(`Content-Type: application/pdf; name="Thandi's will.pdf"`);
  expect(mime).toContain(
    `Content-Disposition: attachment; filename="Thandi's will.pdf"; filename*=UTF-8''Thandi%E2%80%99s%20will.pdf`,
  );
  expect(mime).toContain('Content-Type: application/octet-stream; name="notes.txt"');
  expect(mime).not.toContain('Bcc:');
});
