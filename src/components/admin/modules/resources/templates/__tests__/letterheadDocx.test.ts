/**
 * The blank letterhead as a Word file: page one carries the full letterhead
 * and Word gives the pages after it a small one (a different first page);
 * every page is numbered; the words are the firm's, from COMPANY or the
 * composed letter's own chrome. Read back from the .docx itself.
 */
import { describe, it, expect } from 'vitest';
import { Packer, convertMillimetersToTwip } from 'docx';
import JSZip from 'jszip';
import { COMPANY } from '@/config/companyFacts';
import { buildBlankLetterhead } from '../letterheadDocx';
import { EVERYDAY_FOOTER, type LetterheadVersion } from '../letterheadParticulars';
import { MARGIN_LEFT_MM, MARGIN_RIGHT_MM } from '../letterDocxTheme';

/** A 1×1 PNG, standing in for the logo. */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (char) => char.charCodeAt(0),
);

/** The plain text of a part: its runs joined, the tags gone. */
const text = (xml: string) =>
  [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((match) => match[1]).join('');

async function open(version: LetterheadVersion, logo: Uint8Array | null = PNG) {
  const zip = await JSZip.loadAsync(await Packer.toBuffer(buildBlankLetterhead(version, logo)));
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? '';
  const document = await read('word/document.xml');
  const rels = await read('word/_rels/document.xml.rels');
  // Each header and footer the section names, by its type (first or default).
  const part = async (kind: 'header' | 'footer', type: 'first' | 'default') => {
    const id = new RegExp(`<w:${kind}Reference w:type="${type}" r:id="([^"]+)"`).exec(
      document,
    )?.[1];
    const target = id && new RegExp(`Id="${id}"[^>]*Target="([^"]+)"`).exec(rels)?.[1];
    return target ? read(`word/${target}`) : '';
  };
  return {
    document,
    media: Object.keys(zip.files).filter((path) => path.startsWith('word/media/')),
    firstHeader: await part('header', 'first'),
    header: await part('header', 'default'),
    firstFooter: await part('footer', 'first'),
    footer: await part('footer', 'default'),
  };
}

describe('the blank letterhead in Word', () => {
  it('everyday: the logo and how to reach us on page one, a small head after, the firm along the bottom', async () => {
    const doc = await open('everyday');
    expect(doc.document).toContain('<w:titlePg/>');
    expect(text(doc.firstHeader)).toBe(
      `${COMPANY.phone.display}${COMPANY.email}${COMPANY.address.park}, ${COMPANY.address.city}`,
    );
    expect(doc.firstHeader).toContain('<pic:pic');
    expect(doc.header).toContain('<pic:pic');
    expect(text(doc.header)).toBe('');
    for (const footer of [doc.firstFooter, doc.footer]) {
      expect(text(footer)).toContain(EVERYDAY_FOOTER[0]);
      expect(text(footer)).toContain(COMPANY.addressOneLine);
      expect(footer).toMatch(/PAGE/);
    }
    expect(doc.media).toHaveLength(1);
    // The page number sits at the right margin, not at Word's default one.
    const right = convertMillimetersToTwip(210 - MARGIN_LEFT_MM - MARGIN_RIGHT_MM);
    expect(doc.footer).toContain(`<w:tab w:val="right" w:pos="${right}"/>`);
    // Nothing to fill in: the body is room to write.
    expect(text(doc.document)).toBe('');
  });

  it('legal: the composed letter’s letterhead and footer, and a line for each reference', async () => {
    const doc = await open('legal');
    expect(doc.document).toContain('<w:titlePg/>');
    const head = text(doc.firstHeader);
    expect(head).toContain('Wealthfront (Pty) Ltd');
    expect(head).toContain('25 Sovereign Drive, Route 21 Business Park');
    expect(head).toContain('Authorised Financial Services Provider — FSP 54606');
    expect(text(doc.header)).toBe('');
    for (const footer of [doc.firstFooter, doc.footer]) {
      expect(text(footer)).toContain('Registration Number: 2024/071953/07.');
      expect(footer).toMatch(/PAGE/);
    }
    expect(text(doc.document)).toBe('Date:Our ref:Your ref:');
    // The first line stands clear of the letterhead's rule.
    expect(doc.document).toMatch(
      /<w:spacing w:after="120" w:before="240"\/><\/w:pPr><w:r>.*?Date:/,
    );
  });

  it('sets the firm’s name in type when the logo could not load', async () => {
    const doc = await open('everyday', null);
    expect(doc.media).toHaveLength(0);
    expect(text(doc.firstHeader)).toMatch(/^Navigate Wealth/);
    expect(text(doc.header)).toBe('Navigate Wealth');
  });
});
