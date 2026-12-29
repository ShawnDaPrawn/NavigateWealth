/**
 * contact-pdf-generator.ts — PDF Assembly Contract
 * ================================================
 *
 * 221 statements, 0% coverage before this file. It builds a branded PDF from a
 * public web form's contents using raw PDF 1.4 primitives — no library — and
 * base64-encodes it for a SendGrid attachment.
 *
 * Two things make that worth testing rather than trusting:
 *
 *   1. **It is a string-injection surface.** Every field label, field value, the
 *      title and the free-text message go into the content stream as
 *      `(...) Tj`. An unescaped `)` closes the literal early and the remainder
 *      is read as PDF operators. `pdfEscape` handles `\`, `(`, `)` and strips
 *      `\r`, and the input comes from an unauthenticated public form — so the
 *      escaping is asserted for each of those characters in each position they
 *      can reach.
 *   2. **It hand-writes the xref table.** Byte offsets are computed from the
 *      encoded header and body; if the arithmetic and the emitted bytes ever
 *      disagree, the file opens in some readers and not others. The tests check
 *      the structural invariants a reader relies on.
 *
 * Nothing is mocked but the logger — the module has no other dependency.
 */
import { describe, it, expect, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { generateContactPdf, pngAsPdfImage } = await import('../contact-pdf-generator.ts');
const { BRAND_LOGO_ON_INK_PNG, BRAND_LOGO_DARK_PNG } =
  await import('../../../../shared/brand/brandLogoPng.ts');

type Data = Parameters<typeof generateContactPdf>[0];

const base = (over: Partial<Data> = {}): Data => ({
  formType: 'contact',
  title: 'New Contact Enquiry',
  submittedAt: '2026-01-15T14:30:00.000Z',
  fields: [
    { label: 'Name', value: 'Thabo Mokoena' },
    { label: 'Email', value: 'thabo@example.com' },
  ],
  ...over,
});

/** Decodes the base64 attachment back to the PDF source text. */
function decode(b64: string): string {
  return Buffer.from(b64, 'base64').toString('latin1');
}

const pdf = (over: Partial<Data> = {}) => decode(generateContactPdf(base(over)));

// ============================================================================
// STRUCTURE — what a PDF reader requires
// ============================================================================

describe('PDF structure', () => {
  it('returns decodable base64', () => {
    const b64 = generateContactPdf(base());
    expect(b64).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(decode(b64).length).toBeGreaterThan(500);
  });

  it('opens with a 1.4 header and a binary marker', () => {
    // The binary comment line is what tells a reader (and FTP-style transports)
    // that the file is not plain text.
    const out = pdf();
    expect(out.startsWith('%PDF-1.4\n')).toBe(true);
    expect(out.slice(9, 10)).toBe('%');
  });

  it('ends with the end-of-file marker', () => {
    expect(pdf().trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('carries a cross-reference table and a trailer that points at it', () => {
    const out = pdf();
    expect(out).toContain('xref\n');
    expect(out).toContain('trailer\n');
    expect(out).toMatch(/\/Root 1 0 R/);
    const startxref = Number(out.match(/startxref\n(\d+)\n/)![1]);
    // The offset must actually land on the xref keyword, or a reader cannot
    // find the object table. This is the arithmetic worth checking.
    expect(out.slice(startxref, startxref + 4)).toBe('xref');
  });

  it('declares a size matching the objects it wrote', () => {
    const out = pdf();
    const size = Number(out.match(/\/Size (\d+)/)![1]);
    const objectCount = (out.match(/^\d+ 0 obj$/gm) || []).length;
    // /Size is object count + 1 (the free head entry).
    expect(size).toBe(objectCount + 1);
    // The xref subsection header must agree.
    expect(out).toContain(`xref\n0 ${size}\n`);
  });

  it('lists one xref entry per object plus the free head entry', () => {
    const out = pdf();
    const size = Number(out.match(/\/Size (\d+)/)![1]);
    const entries = out.match(/^\d{10} \d{5} [nf] $/gm) || [];
    expect(entries).toHaveLength(size);
    expect(entries[0]).toBe('0000000000 65535 f ');
  });

  it('declares A4 page dimensions', () => {
    expect(pdf()).toContain('/MediaBox [0 0 595.28 841.89]');
  });

  it('embeds both fonts it references', () => {
    const out = pdf();
    expect(out).toMatch(/\/F1 /);
    expect(out).toMatch(/\/F2 /);
    // Every font invoked by the content stream must be in the resources, or the
    // text silently fails to render.
    for (const font of new Set(out.match(/\/F\d(?= \d+ Tf)/g) || [])) {
      expect(out).toMatch(new RegExp(`${font.replace('/', '\\/')} \\d+ \\d+ R`));
    }
  });
});

// ============================================================================
// INJECTION — the input is from an unauthenticated public form
// ============================================================================

describe('content escaping', () => {
  /**
   * `pdfEscape` doubles a backslash and backslash-escapes the parentheses. The
   * risk is a value that closes its own literal: `) Tj ET ... BT (` would let a
   * form submission emit its own PDF operators. The assertion is therefore
   * about BALANCE — every unescaped parenthesis in the output must be one the
   * generator wrote.
   */
  const HOSTILE = ') Tj ET 1 0 0 rg BT /F2 40 Tf 100 700 Td (INJECTED';

  it.each([
    ['a field value', (v: string) => base({ fields: [{ label: 'Name', value: v }] })],
    ['a field label', (v: string) => base({ fields: [{ label: v, value: 'x' }] })],
    ['the title', (v: string) => base({ title: v })],
    ['the message', (v: string) => base({ message: v })],
  ])('escapes a closing parenthesis in %s', (_label, build) => {
    const out = decode(generateContactPdf(build(HOSTILE)));
    // The security property: the payload's `)` must never appear UNESCAPED,
    // because an unescaped one closes the literal and lets the rest be read as
    // operators. A lookbehind is required — the escaped form `\) Tj ET ...`
    // still contains the substring `) Tj ET ...`, so a plain `not.toContain`
    // would fail on correctly escaped output.
    expect(out).not.toMatch(/(?<!\\)\) Tj ET 1 0 0 rg/);
    expect(out).not.toMatch(/(?<!\\)\(INJECTED\) Tj/);
    // And it did reach the document — escaped. (A field VALUE additionally goes
    // through `wrapValue`, which re-tokenises on whitespace, so the payload is
    // split across wrapped lines rather than surviving contiguously. Both
    // outcomes are safe; only the escaping is asserted here.)
    expect(out).toMatch(/\\\)|\\\(/);
    expect(out).toContain('INJECTED');
  });

  it.each([
    ['a backslash', 'C:\\Users\\thabo', '\\\\Users\\\\thabo'],
    ['an opening parenthesis', 'Mokoena (Pty) Ltd', '\\(Pty\\) Ltd'],
  ])('escapes %s', (_label, value, expected) => {
    const out = pdf({ fields: [{ label: 'Company', value }] });
    expect(out).toContain(expected);
  });

  it('strips carriage returns rather than emitting them into a stream', () => {
    // A bare \r inside a content stream is a line terminator to some parsers.
    const out = pdf({ message: 'Line one\r\nLine two' });
    expect(out).not.toContain('Line one\r');
  });

  it('leaves the operators it wrote itself intact', () => {
    // The counterpart to the escaping tests: if pdfEscape were applied to the
    // whole stream rather than to values, the PDF would be inert.
    const out = pdf();
    expect(out).toContain('BT\n');
    expect(out).toContain('ET\n');
    expect(out).toMatch(/\d+ \d+ Td/);
  });

  it('renders a value that is nothing but delimiters', () => {
    expect(() =>
      generateContactPdf(base({ fields: [{ label: '(', value: ')\\' }] })),
    ).not.toThrow();
  });
});

// ============================================================================
// LAYOUT DECISIONS
// ============================================================================

describe('form type badge', () => {
  it.each([
    ['contact', 'CONTACT ENQUIRY'],
    ['consultation', 'CONSULTATION REQUEST'],
    ['quote', 'QUOTE REQUEST'],
  ] as const)('labels a %s form as %s', (formType, badge) => {
    expect(pdf({ formType })).toContain(`(${badge}) Tj`);
  });

  it('falls back to a generic badge for an unrecognised form type', () => {
    // The type comes from the request, so an unknown value must degrade to a
    // label rather than printing `undefined` on a client-facing document.
    expect(pdf({ formType: 'newsletter' as Data['formType'] })).toContain('(ENQUIRY) Tj');
  });

  it('draws the logo in the header, on the ink it was flattened onto', () => {
    const out = pdf();
    expect(out).toContain('0.051 0.086 0.149 rg');
    expect(out).toMatch(/q [\d.]+ 0 0 16 \d+ [\d.]+ cm \/Im1 Do Q/);
    expect(out).toContain('/XObject << /Im1 5 0 R >>');
    expect(out).toContain(
      `/Subtype /Image /Width ${BRAND_LOGO_ON_INK_PNG.width} /Height ${BRAND_LOGO_ON_INK_PNG.height}`,
    );
    expect(out).toContain('/Predictor 15 /Colors 3');
    // The name in type is only the fallback.
    expect(out).not.toContain('(NAVIGATE WEALTH) Tj');
  });

  it('only carries an 8-bit RGB PNG with no alpha as it is', () => {
    const image = pngAsPdfImage(BRAND_LOGO_ON_INK_PNG.base64);
    expect(image).not.toBeNull();
    expect(image!.width).toBe(BRAND_LOGO_ON_INK_PNG.width);
    expect(image!.data.charCodeAt(0)).toBe(0x78); // a zlib stream
    // The transparent logo has an alpha channel, which would need an SMask.
    expect(pngAsPdfImage(BRAND_LOGO_DARK_PNG.base64)).toBeNull();
    expect(pngAsPdfImage(btoa('not a png'))).toBeNull();
  });
});

describe('timestamp', () => {
  it('renders the submission time in South African local time', () => {
    // 14:30 UTC is 16:30 in Johannesburg. A timestamp two hours out on an
    // enquiry record is the kind of thing nobody notices until it matters.
    const out = pdf({ submittedAt: '2026-01-15T14:30:00.000Z' });
    expect(out).toMatch(/Submitted: .*15 January 2026/);
    expect(out).toMatch(/16:30/);
  });

  it('names the weekday', () => {
    expect(pdf({ submittedAt: '2026-01-15T14:30:00.000Z' })).toContain('Thursday');
  });

  it('does not fail on an unparseable timestamp', () => {
    // `new Date('nonsense').toLocaleString()` yields "Invalid Date" rather than
    // throwing, so the catch never fires — the PDF still generates and shows
    // that string. Pinned because the fallback reads as if it returned the raw
    // input, and it does not.
    const out = pdf({ submittedAt: 'not-a-date' });
    expect(out).toContain('Submitted: Invalid Date');
  });

  it('does not fail on an empty timestamp', () => {
    expect(() => generateContactPdf(base({ submittedAt: '' }))).not.toThrow();
  });
});

describe('fields and message', () => {
  it('renders every field it is given, label and value', () => {
    const out = pdf({
      fields: [
        { label: 'Name', value: 'Thabo Mokoena' },
        { label: 'Email', value: 'thabo@example.com' },
        { label: 'Phone', value: '082 123 4567' },
        { label: 'Product', value: 'Retirement Annuity' },
      ],
    });
    for (const text of ['Name', 'Thabo Mokoena', 'Phone', '082 123 4567', 'Retirement Annuity']) {
      expect(out).toContain(text);
    }
  });

  it('produces a document with no fields at all', () => {
    // A form can be submitted with only a message; an empty field list must not
    // produce a broken file.
    const out = pdf({ fields: [] });
    expect(out.startsWith('%PDF-1.4\n')).toBe(true);
    expect(out.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('omits the message block when there is no message', () => {
    expect(pdf({ message: undefined })).not.toContain('(Message) Tj');
  });

  it('includes the message block when there is one', () => {
    expect(pdf({ message: 'Please call me back.' })).toContain('Please call me back.');
  });

  it('wraps a long message across many lines', () => {
    const out = pdf({ message: 'word '.repeat(300).trim() });
    const shortOut = pdf({ message: 'word' });
    // Each wrapped line is its own text-positioning block.
    const lines = (out.match(/ Td\n/g) || []).length;
    const shortLines = (shortOut.match(/ Td\n/g) || []).length;
    expect(lines).toBeGreaterThan(shortLines + 10);
  });

  it('keeps every drawn line on the page, however long the message', () => {
    /**
     * The bug this guards. The message loop had no space check — unlike the
     * field loop above it, which breaks at `y < margin + 140` — so a long
     * enquiry kept decrementing `y` past zero and the overflowing lines were
     * written into the content stream at NEGATIVE coordinates. They are in the
     * file; no reader draws them. A 1,000-word message lost 29 lines that way,
     * a 3,000-word one lost 154, and the Action Required banner went off-page
     * with them. Nothing looked wrong: the PDF opened and appeared complete.
     */
    for (const words of [50, 300, 1000, 3000, 20000]) {
      const out = pdf({ message: 'word '.repeat(words).trim() });
      const ys = (out.match(/(-?[\d.]+) (-?[\d.]+) Td/g) || []).map((t) => Number(t.split(' ')[1]));
      expect(Math.min(...ys)).toBeGreaterThan(0);
      // The banner sits below the message block, so it is the canary: if the
      // message ran long, the banner was the first thing pushed off-page.
      expect(out).toContain('(Action Required');
    }
  });

  it('says how much it left out rather than stopping mid-sentence', () => {
    const out = pdf({ message: 'word '.repeat(1000).trim() });
    const note = out.match(/\(\.\.\. (\d+) more lines? - full message is in the email body\) Tj/);
    expect(note).not.toBeNull();
    expect(Number(note![1])).toBeGreaterThan(0);
  });

  it('adds no truncation note when the whole message fits', () => {
    for (const words of [1, 20, 50, 300]) {
      expect(pdf({ message: 'word '.repeat(words).trim() })).not.toContain('more line');
    }
  });

  it('counts the omitted lines correctly', () => {
    // The note has to be trustworthy: kept + omitted must equal the wrap total.
    const message = 'word '.repeat(3000).trim();
    const out = pdf({ message });
    const omitted = Number(
      out.match(/\(\.\.\. (\d+) more lines? - full message is in the email body\) Tj/)![1],
    );
    // The generator wraps at 80 characters; 'word ' is 5, so the total line
    // count is derivable without reaching into the module.
    const totalLines = Math.ceil((3000 * 5 - 1) / 80);
    const drawn = (out.match(/\(word( word)*\) Tj/g) || []).length;
    expect(drawn + omitted).toBeCloseTo(totalLines, -1);
  });

  it('uses plain ASCII in the truncation note', () => {
    // `encode()` masks to Latin-1, so a typographic ellipsis would become a
    // stray byte in the one line whose job is to be readable.
    const out = pdf({ message: 'word '.repeat(1000).trim() });
    expect(out).toContain('(... ');
    expect(out).not.toContain('\u2026');
  });

  it('still renders a message when the fields have used most of the page', () => {
    // Degenerate case: `maxLines` floors at 1, so the message block always
    // shows something rather than collapsing to nothing.
    const many = Array.from({ length: 40 }, (_, i) => ({ label: `F${i}`, value: `V${i}` }));
    const out = pdf({ fields: many, message: 'word '.repeat(500).trim() });
    const ys = (out.match(/(-?[\d.]+) (-?[\d.]+) Td/g) || []).map((t) => Number(t.split(' ')[1]));
    expect(Math.min(...ys)).toBeGreaterThan(0);
    expect(out).toContain('(Message) Tj');
  });

  it('continues on the next page when the answers do not fit, and loses none', () => {
    const fields = Array.from({ length: 40 }, (_, i) => ({ label: `F${i}`, value: `V${i}.` }));
    fields.push({
      label: 'Notes',
      value: Array.from({ length: 900 }, (_, i) => `n${i}`).join(' '),
    });
    const out = pdf({ fields, message: 'Thank you' });

    for (let i = 0; i < 40; i++) expect(out).toContain(`(V${i}.) Tj`);
    expect(out).toContain('n899) Tj');
    expect(out).toContain('(Thank you) Tj');
    // Each page is a page object of its own, and all are listed.
    const pages = out.match(/\/Type \/Page /g)!.length;
    expect(pages).toBeGreaterThan(3);
    expect(out).toContain(`/Count ${pages} `);
    expect(out.match(/\(Navigate Wealth {2}\|/g)).toHaveLength(pages);
    // Nothing is drawn into the footer, which starts 85 points up.
    const rows = [...out.matchAll(/F[12] 10 Tf\n[\d.]+ (-?[\d.]+) Td/g)].map((m) => Number(m[1]));
    expect(Math.min(...rows)).toBeGreaterThan(85);
  });

  it('gives a message its own page when the answers end at the foot of one', () => {
    const fields = Array.from({ length: 16 }, (_, i) => ({ label: `F${i}`, value: `V${i}` }));
    expect(pdf({ fields })).toContain('/Count 1 ');
    expect(pdf({ fields, message: 'Thank you' })).toContain('/Count 2 ');
  });

  it('wraps a long title instead of running off the page', () => {
    const out = pdf({ title: `Quote Request for ${'Maximilian '.repeat(4)}(Employee Benefits)` });
    expect(out.match(/\/F2 16 Tf/g)).toHaveLength(2);
  });

  it.each([
    ['line breaks, which the public form lets through', 'a\n'.repeat(50)],
    ['more words than a page holds', 'Maximilian '.repeat(300)],
  ])('ends, and prints every answer on a page, when the title has %s', (_, title) => {
    // Without room for one answer below the title the loop never ended, so one
    // request to a public form could use up the server's memory.
    const out = pdf({ title });
    for (const { label, value } of base().fields) {
      const row = out.match(new RegExp(`([\\d.-]+) Td\n\\(${label}:\\) Tj`));
      expect(Number(row?.[1])).toBeGreaterThan(85); // the footer starts there
      expect(out).toContain(`(${value}) Tj`);
    }
    expect(out).toContain(`/Count ${title.includes('\n') ? 1 : 2} `);
  });

  it('preserves blank lines between paragraphs', () => {
    // `wordWrap` pushes an empty line for an empty paragraph, so the shape of a
    // client's message survives.
    const out = pdf({ message: 'First paragraph.\n\nSecond paragraph.' });
    expect(out).toContain('First paragraph.');
    expect(out).toContain('Second paragraph.');
  });

  it('wraps a single field value that is too long for one line', () => {
    const out = pdf({
      fields: [{ label: 'Notes', value: 'detail '.repeat(60).trim() }],
    });
    expect((out.match(/Td/g) || []).length).toBeGreaterThan(10);
  });

  it('cuts a word that is longer than its line, in an answer and in a message', () => {
    const out = pdf({
      fields: [{ label: 'Ref', value: 'A'.repeat(400) }],
      message: 'B'.repeat(200),
    });
    const drawn = (letter: string) =>
      [...out.matchAll(new RegExp(`\\((${letter}+)\\) Tj`, 'g'))].map(([, text]) => text.length);
    expect(drawn('A')).toEqual([...Array(8).fill(49), 8]);
    expect(drawn('B')).toEqual([79, 79, 42]);
    expect(out).toMatch(/\(Ref:\) Tj\nET\nBT\n.*\n.*\n.*\n\(A/); // beside its label
  });

  it('wraps a label that is wider than its column, and leaves no answer out beside it', () => {
    const label = 'Investment: Tax-Free Savings Account (TFSA)';
    const out = pdf({ fields: [{ label, value: 'R3,000 /month' }, ...base().fields] });
    expect(out).toContain('(Investment: Tax-Free Savings) Tj');
    expect(out).toContain('(Account \\(TFSA\\):) Tj');
    for (const { value } of base().fields) expect(out).toContain(`(${value}) Tj`);
    const height = (text: string) => Number(out.match(new RegExp(`([\\d.]+) Td\n\\(${text}`))?.[1]);
    expect(height('Investment')).toBe(height('R3,000'));
    expect(height('Account')).toBeLessThan(height('Investment'));
    expect(height('Name')).toBeLessThan(height('Account'));
  });

  it('handles a very long field list without corrupting the xref', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      label: `Field ${i}`,
      value: `Value ${i}`,
    }));
    const out = pdf({ fields: many });
    const startxref = Number(out.match(/startxref\n(\d+)\n/)![1]);
    expect(out.slice(startxref, startxref + 4)).toBe('xref');
  });
});

// ============================================================================
// ENCODING — a known limitation, pinned so it is not a surprise
// ============================================================================

describe('character encoding', () => {
  it('renders plain ASCII names faithfully', () => {
    expect(pdf({ fields: [{ label: 'Name', value: 'Thabo Mokoena' }] })).toContain('Thabo Mokoena');
  });

  it('prints a name in the nearest letters the fonts have', () => {
    // KNOWN LIMITATION: the two standard fonts are WinAnsi-encoded. A name
    // outside it needs an embedded Unicode font, which is a feature.
    const out = pdf({ fields: [{ label: 'Name', value: 'Zoë Ṋetshiavha 张伟' }] });
    expect(out).toContain('(Zo\u00eb Netshiavha ??) Tj');
  });

  it('prints a number copied from a contact card without its unseen marks', () => {
    const out = pdf({ fields: [{ label: 'Phone', value: '\u202a+27 82 000 0000\u202c' }] });
    expect(out).toContain('(+27 82 000 0000) Tj');
  });

  it('prints the quotes and dashes a phone types by itself', () => {
    expect(pdf({ message: 'I’m “set” – 5 % of €9…' })).toContain(
      '(I\\222m \\223set\\224 \\226 5 % of \\2009\\205) Tj',
    );
  });

  it.each([
    ['ĩ', 'i'],
    ['Ĩ', 'I'],
    ['ŝ', 's'],
    ['⨩', '?'],
  ])('never lets the last byte of %s act as a bracket', (char, printed) => {
    // U+0129 ends in 0x29, a closing bracket: the text would end there and the
    // rest of the visitor's answer would be read as drawing instructions.
    const out = pdf({ fields: [{ label: 'Name', value: `A${char} Tj ET 0 0 9 9 re f` }] });
    expect(out).toContain(`(A${printed} Tj ET 0 0 9 9 re f) Tj`);
  });

  it('produces a file that still decodes as base64 with non-ASCII input', () => {
    const b64 = generateContactPdf(base({ message: 'Grüße — 你好' }));
    expect(() => Buffer.from(b64, 'base64')).not.toThrow();
    expect(decode(b64).trimEnd().endsWith('%%EOF')).toBe(true);
  });
});
