// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DocumentReadError, extractDocumentText, splitIntoParts } from '../extractDocumentText';
import { normaliseExtractedText } from '../../../../../utils/documents/pdfText';

describe('splitIntoParts', () => {
  it('leaves text that fits in one entry alone', () => {
    expect(splitIntoParts('short', 100)).toEqual(['short']);
  });

  it('splits long text at paragraph breaks, losing nothing', () => {
    const para = 'x'.repeat(60);
    const text = [para, para, para, para].join('\n\n');
    const parts = splitIntoParts(text, 130);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(130);
    expect(parts.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
  });

  it('still splits text with no paragraph or sentence breaks', () => {
    const parts = splitIntoParts('y'.repeat(250), 100);
    expect(parts.map((p) => p.length)).toEqual([100, 100, 50]);
  });
});

describe('normaliseExtractedText', () => {
  it('collapses runs of spaces and blank lines but keeps paragraphs', () => {
    expect(normaliseExtractedText('a   b\r\n\r\n\r\n\r\nc \t d ')).toBe('a b\n\nc d');
  });
});

describe('extractDocumentText', () => {
  it('reads a text file', async () => {
    const body = 'The annual TFSA limit is R36,000 and the lifetime limit is R500,000.';
    const doc = await extractDocumentText(new File([body], 'notes.txt', { type: 'text/plain' }));
    expect(doc).toEqual({ text: body, pages: null });
  });

  it('reads the visible text of a saved web page, keeping table rows together', async () => {
    const html = `<html><head><title>x</title><script>var hidden = 1;</script></head><body>
      <nav>Menu</nav><h1>Rates of tax</h1>
      <table><tr><th>Taxable income</th><th>Rate</th></tr>
      <tr><td>1 – 237 100</td><td>18%</td></tr></table></body></html>`;
    const doc = await extractDocumentText(new File([html], 'rates.html', { type: 'text/html' }));
    expect(doc.text).toContain('Rates of tax');
    expect(doc.text).toMatch(/1 – 237 100 \| 18%/);
    expect(doc.text).not.toContain('hidden');
    expect(doc.text).not.toContain('Menu');
  });

  it('keeps the letters of a file saved in the Windows alphabet', async () => {
    const text = 'The caf\u00e9 rule: an adviser may accept a r\u00e9sum\u00e9 and one coffee.';
    const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
    expect((await extractDocumentText(new File([bytes], 'notes.txt'))).text).toBe(text);
    const page = await extractDocumentText(new File([bytes], 'notes.html'));
    expect(page.text).toBe(text);
  });

  it('refuses a format it cannot read, in words an admin understands', async () => {
    const file = new File(['PK'], 'handbook.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    await expect(extractDocumentText(file)).rejects.toBeInstanceOf(DocumentReadError);
  });

  it('refuses a file with no real text', async () => {
    await expect(
      extractDocumentText(new File(['  '], 'empty.txt', { type: 'text/plain' })),
    ).rejects.toThrow('no text');
  });
});
