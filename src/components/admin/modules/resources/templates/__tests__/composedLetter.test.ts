// @vitest-environment jsdom
import JSZip from 'jszip';
import { afterEach, expect, it, vi } from 'vitest';
import type { FormBlock } from '../../builder/types';
import type { LetterMeta } from '../LetterheadPdfLayout';
import { exportLetterAsDocx } from '../letterDocxExport';
import { prefillData } from '../../components/library/formLibrary';

const variables = [{ key: 'fee', label: 'Fee', defaultValue: '1%' }];

vi.mock('@/shared/brand/loadBrandLogo', () => ({ loadBrandLogoPng: async () => null }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Capture the actual download and read the Word XML back from its archive.
async function download(
  blocks: FormBlock[],
  meta: LetterMeta,
  name?: string,
  data?: Record<string, unknown>,
) {
  const create = vi.fn((_blob: Blob) => 'blob:letter');
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await exportLetterAsDocx(blocks, meta, name, data);
  expect(click).toHaveBeenCalledOnce();
  const link = click.mock.contexts[0];
  if (!(link instanceof HTMLAnchorElement)) throw new Error('Expected a download link');
  expect(link.href).toBe('blob:letter');
  const zip = await JSZip.loadAsync(create.mock.calls[0][0]);
  const xml = await zip.file('word/document.xml')!.async('string');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  const values = (tag: string) =>
    [...doc.getElementsByTagName('w:' + tag)].map((node) => node.textContent);
  await vi.waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:letter'));
  expect(link.isConnected).toBe(false);
  return { name: link.download, xml, paragraphs: values('p'), rows: values('tr') };
}

it('exports the addressed letter, formatting, lists and closing in reading order', async () => {
  const content = [
    '<h1>Review</h1><h2>Plan</h2><h3>Actions</h3>',
    '<p><b>Read <em><u>this</u></em></b><br>today</p>',
    '<ol><li>Read</li><li>Sign</li></ol><ul><li>Keep a copy</li></ul>',
    '<div>Reference copy</div>',
  ].join('');
  const letter = await download(
    [
      { id: 'h', type: 'section_header', data: { number: '1.', title: 'Changes' } },
      { id: 'body', type: 'text', data: { content } },
      { id: 'next', type: 'page_break', data: {} },
      { id: 'note', type: 'fine_print', data: { content: '<p>Private</p>' } },
    ],
    {
      date: '12 April 2026',
      recipientName: 'Obsolete recipient',
      recipients: [
        { name: 'Alex', title: 'Trustee', company: 'A & B', address: 'One Road\nCape Town' },
        { name: 'Pat' },
      ],
      reference: 'NW-1',
      subject: 'Annual review',
      closing: 'Sincerely',
      signatories: [{ name: 'Kim', title: 'Adviser' }, { name: 'Sam' }],
    },
    'Annual / Review!',
  );
  expect(letter.name).toBe('Annual_Review.docx');
  const text = letter.paragraphs.join('|');
  expect(text).not.toContain('Obsolete recipient');
  expect(text).toMatch(
    /12 April 2026.*Alex.*Trustee.*A & B.*One Road.*Cape Town.*Pat.*NW-1.*Annual review/,
  );
  expect(text).toContain(
    '1. CHANGES|Review|Plan|Actions|Read thistoday|1. Read|2. Sign|• Keep a copy|Reference copy',
  );
  expect(text).toMatch(/Private.*Sincerely,.*Kim.*Adviser — Navigate Wealth.*Sam/);
  for (const tag of ['w:pageBreakBefore', 'w:br', 'w:u', 'w:i', 'w:b'])
    expect(letter.xml).toContain('<' + tag);
  for (const level of [1, 2, 3]) expect(letter.xml).toContain('w:val="Heading' + level + '"');
});

it('keeps editable grids, repeating table headers and optional signature dates', async () => {
  const letter = await download(
    [
      { id: 'intro', type: 'instructional_callout', data: { text: 'Complete below' } },
      {
        id: 'f',
        type: 'field_grid',
        data: {
          fields: [
            { label: 'Name', value: 'Pat' },
            { label: 'Contact' },
            { label: 'Office', value: 'HQ' },
          ],
        },
      },
      {
        id: 't',
        type: 'table',
        data: {
          hasColumnHeaders: true,
          columnHeaders: ['Fund', 'Fee'],
          rows: [{ id: 'a', cells: [{ type: 'text', value: 'Local' }, { type: 'text' }] }],
        },
      },
      { id: 's', type: 'signature', data: { signatories: [{ label: 'Client' }] } },
      {
        id: 'w',
        type: 'signature',
        data: { showDate: false, signatories: [{ label: 'Witness' }] },
      },
      { id: 'unknown', type: 'risk_profile', data: {} },
    ],
    {},
  );
  expect(letter.name).toBe('Navigate_Wealth_Letter.docx');
  expect(letter.rows).toEqual([
    expect.stringMatching(/^Name: PatContact: _+$/),
    'Office: HQ',
    'FundFee',
    'Local',
  ]);
  expect(letter.xml).toContain('<w:tblHeader');
  expect(letter.paragraphs.join('|')).toMatch(
    /Complete below.*Client.*Date: _+.*Witness.*\[Risk Profile\]/,
  );
  expect(letter.paragraphs.filter((p) => p?.startsWith('Date:'))).toHaveLength(1);
});

it('writes to the chosen client, with every detail that the page shows', async () => {
  const data = prefillData({
    id: 'c1',
    firstName: 'Thandi',
    lastName: 'Mokoena',
    email: 'thandi@example.com',
    profile: { title: 'Ms', residentialAddressLine1: '1 Main Road', residentialCity: 'Pretoria' },
  });
  const blocks = [
    { id: 'a', type: 'text', data: { content: '<p>Dear {{profile_first_name}},</p>' } },
    {
      id: 'k',
      type: 'smart_clause',
      data: { clauseNumber: '4.', title: 'Fees', content: '<p>The fee is {fee}.</p>', variables },
    },
    { id: 'n', type: 'smart_clause', data: { content: '<p>No heading</p>' } },
    {
      id: 'c',
      type: 'container',
      data: {
        blocks: [
          {
            id: 'g',
            type: 'field_grid',
            data: {
              fields: [
                { label: 'Email', key: 'profile_email' },
                { label: 'Tax number', key: 'profile_tax_number' },
              ],
            },
          },
        ],
      },
    },
    {
      id: 't',
      type: 'table',
      data: {
        hasColumnHeaders: true,
        hasRowHeaders: true,
        columnHeaders: ['On file'],
        rowHeaders: ['City'],
        rows: [
          { id: 'r1', cells: [{ type: 'field', value: 'address.physicalCity' }] },
          { id: 'r2', cells: [{ type: 'field', value: 'address.physicalCode' }] },
        ],
      },
    },
  ];
  const letter = await download(blocks as FormBlock[], {}, 'To Thandi', data);
  expect(letter.paragraphs.join('|')).toMatch(
    /Ms Thandi Mokoena\|1 Main Road\|Pretoria\|.*Dear Thandi,\|4\. Fees\|The fee is 1%\.\|No heading\|/,
  );
  expect(letter.rows).toEqual([
    expect.stringMatching(/^Email: thandi@example\.comTax number: _+$/),
    'On file',
    'CityPretoria',
    'Row 2',
  ]);
});

it('holds what the page shows: sections that apply, words to initial, no line without a question', async () => {
  const text = (id: string, content: string) => ({ id, type: 'text', data: { content } });
  const married = (conditionValue: string, words: string) => ({
    id: conditionValue,
    type: 'container',
    data: {
      conditionVariable: 'profile_marital_status',
      conditionValue,
      blocks: [text(words, `<p>${words}</p>`)],
    },
  });
  const letter = await download(
    [
      married('Married', 'About your marriage contract'),
      married('Single', 'About living alone'),
      {
        id: 'i',
        type: 'clause_initial',
        data: { text: 'I have read this', initialLabel: 'Initials' },
      },
      {
        id: 'g',
        type: 'field_grid',
        data: { columns: 2, fields: [{ label: 'One' }, { label: 'Two' }, { label: 'Three' }] },
      },
    ] as FormBlock[],
    {},
    'Sections',
    { profile_marital_status: 'Married' },
  );
  const words = letter.paragraphs.join('|');
  expect(words).toContain('About your marriage contract');
  expect(words).not.toContain('About living alone');
  expect(words).toMatch(/I have read this\|Initials: _+\|/);
  expect(letter.rows.at(-1)).toMatch(/^Three: _+$/);
  expect(letter.rows.at(-1)?.match(/_+/g)).toHaveLength(1);
});
