import { beforeEach, expect, it, vi } from 'vitest';

const read = vi.hoisted(() => ({ pdf: vi.fn(), word: vi.fn() }));
vi.mock('../../../../../../utils/documents/pdfText', () => ({
  pdfToText: read.pdf,
  normaliseExtractedText: (text: string) => text.trim(),
}));
vi.mock('../../../../../../utils/documents/wordText', () => ({ wordToText: read.word }));
vi.mock('../../../../../../utils/logger', () => ({ logger: { error: vi.fn() } }));

import { readSource, sourceProblem } from '../sourceFile';

beforeEach(() => {
  read.pdf.mockReset().mockResolvedValue({ text: ' R1,312 a month ' });
  read.word.mockReset().mockResolvedValue('Minutes of the meeting');
});

it('takes a PDF, a Word document and a picture, and says why not for the rest', () => {
  for (const name of ['Quote.PDF', 'notes.docx', 'scan.jpg', 'photo.jpeg', 'card.png']) {
    expect(sourceProblem(new File(['x'], name))).toBeNull();
  }
  expect(sourceProblem(new File(['x'], 'old.doc'))).toContain('Save it as .docx or PDF first');
  expect(sourceProblem(new File(['x'], 'clients.xlsx'))).toContain('is not a PDF');
  expect(sourceProblem(new File([], 'empty.pdf'))).toContain('is empty');
  const large = new File(['x'], 'large.pdf');
  Object.defineProperty(large, 'size', { value: 16 * 1024 * 1024 });
  expect(sourceProblem(large)).toContain('larger than 15 MB');
});

it('sends the text of a document along, and names its kind when Windows did not', async () => {
  const pdf = await readSource(new File(['x'], 'Quote.pdf'));
  expect(pdf.text).toBe('R1,312 a month');
  expect(pdf.file.type).toBe('application/pdf');
  expect((await readSource(new File(['x'], 'notes.docx'))).text).toBe('Minutes of the meeting');
});

it('keeps a file it cannot read, without text', async () => {
  read.pdf.mockRejectedValue(new Error('Password needed'));
  expect((await readSource(new File(['x'], 'locked.pdf'))).text).toBe('');
  expect((await readSource(new File(['x'], 'photo.png'))).text).toBe('');
});
