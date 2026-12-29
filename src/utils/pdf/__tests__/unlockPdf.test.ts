// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  decodePDFRawStream,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
} from 'pdf-lib';
import { readPdfPages } from '@/test/pdfText';
import { unlockPdf, type LockedPdfError } from '../unlockPdf';
import { LOCKED, lockedFile, OWNERS_PASSWORD, PASSWORD, RESTRICTED } from './lockedFiles';

/** What a program finds under a name in the catalogue; it refuses a file that is still locked. */
async function inCatalogue(bytes: Uint8Array, name: string) {
  return (await PDFDocument.load(bytes)).catalog.lookup(PDFName.of(name));
}

const streamText = (stream: unknown) => {
  const packed = stream as PDFRawStream;
  const bytes = packed.dict.has(PDFName.of('Filter'))
    ? decodePDFRawStream(packed).decode()
    : packed.asUint8Array();
  return new TextDecoder().decode(bytes);
};

/** What a person and a program find in the page, whatever it was locked with. */
async function contentsOf(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes);
  return {
    pages: await readPdfPages(bytes.slice().buffer),
    title: pdf.getTitle(),
    field: pdf.getForm().getTextField('Client').getText(),
    format: /<dc:format>.*<\/dc:format>/.exec(
      streamText(await inCatalogue(bytes, 'Metadata')),
    )?.[0],
  };
}

const CONTENTS = {
  pages: ['Made-up statement 2026'],
  title: 'Made-up statement',
  field: 'Ṋkosi (a) \\ b',
  format: '<dc:format>application/pdf</dc:format>',
};

const problemOf = (bytes: Uint8Array, password?: string) =>
  unlockPdf(bytes, password).then(
    () => 'unlocked',
    (error: LockedPdfError) => error.problem,
  );

it('reads the page that was locked', async () => {
  expect(await contentsOf(lockedFile('not-locked'))).toEqual(CONTENTS);
});

describe.each(LOCKED)('%s', (name) => {
  it('is unlocked with the password that opens it, and with the owner’s', async () => {
    expect(await contentsOf(await unlockPdf(lockedFile(name), PASSWORD))).toEqual(CONTENTS);
    expect(await contentsOf(await unlockPdf(lockedFile(name), OWNERS_PASSWORD))).toEqual(CONTENTS);
  });

  it('stays locked without the right password', async () => {
    expect(await problemOf(lockedFile(name))).toBe('needs-password');
    expect(await problemOf(lockedFile(name), 'something else')).toBe('wrong-password');
  });
});

describe.each(RESTRICTED)('%s', (name) => {
  it('is unlocked without a password, whatever was typed', async () => {
    expect(await contentsOf(await unlockPdf(lockedFile(name)))).toEqual(CONTENTS);
    expect(await contentsOf(await unlockPdf(lockedFile(name), 'typed anyway'))).toEqual(CONTENTS);
  });

  it('keeps a stream whose locked data ends in a line end', async () => {
    const extra = await inCatalogue(await unlockPdf(lockedFile(name)), 'Extra');
    expect(streamText(extra)).toMatch(/ blocks, to the very end \w$/);
  });
});

it('leaves a signature as it is, which stands outside the lock', async () => {
  const signature = await inCatalogue(await unlockPdf(lockedFile('rc4-40'), PASSWORD), 'Signature');
  const entryOf = (name: string) => (signature as PDFDict).lookup(PDFName.of(name)) as PDFHexString;
  expect(entryOf('Reason').decodeText()).toBe('Made up');
  expect([...entryOf('Contents').asBytes()]).toEqual([0x30, 0x03, 0x02, 0x01, 0x07]);
});

it('reads a stream that names its own lock, and takes the name off', async () => {
  const change = (name: Parameters<typeof lockedFile>[0], from: string | RegExp, to: string) => {
    const file = Buffer.from(lockedFile(name)).toString('latin1');
    const changed = file.replace(from, to);
    expect(changed).not.toBe(file);
    return new Uint8Array(Buffer.from(changed, 'latin1'));
  };

  // As Acrobat marks a description that anybody may read.
  const open = change(
    'aes-128-packed',
    '/Type /Metadata',
    '/Type /Metadata /Filter [ /Crypt ] /DecodeParms [ << /Name /Identity >> ]',
  );
  const metadata = await inCatalogue(await unlockPdf(open, PASSWORD), 'Metadata');
  expect(streamText(metadata)).toContain('<dc:format>application/pdf</dc:format>');

  const named = change(
    'aes-128-restricted',
    /\/Filter \/FlateDecode/g,
    '/Filter [ /Crypt /FlateDecode ] /DecodeParms [ << /Name /StdCF >> null ]',
  );
  const extra = await inCatalogue(await unlockPdf(named), 'Extra');
  expect(streamText(extra)).toMatch(/ blocks, to the very end \w$/);
});

it('says why there is no unlocked copy', async () => {
  expect(await problemOf(lockedFile('not-locked'), PASSWORD)).toBe('not-locked');

  const encode = (words: string) => new TextEncoder().encode(words);
  expect(await problemOf(encode('A letter, not a PDF'))).toBe('unreadable');
  const file = (lock: string) =>
    encode(
      `%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n` +
        `trailer\n<< /Root 1 0 R /Encrypt ${lock} >>\nstartxref\n0\n%%EOF\n`,
    );
  expect(await problemOf(file('<< /Filter /Adobe.PubSec /V 4 >>'))).toBe('other-lock');
  expect(await problemOf(file('<< /Filter /Standard /V 3 /R 3 >>'))).toBe('other-lock');
  expect(
    await problemOf(file('<< /Filter /Standard /V 4 /R 4 /StmF /Own /CF << /Own << >> >> >>')),
  ).toBe('other-lock');
  expect(await problemOf(file('9 0 R'))).toBe('unreadable');
});
