import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from '@zip.js/zip.js';
import { LetterRenderer } from '../components/LetterRenderer';
import { exportLetterAsDocx } from '../templates/letterDocxExport';
import type { FormBlock } from '../builder/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const blocks: FormBlock[] = [
  { id: 'title', type: 'section_header', data: { number: '1.', title: 'Review' } },
  { id: 'body', type: 'text', data: { content: '<p>View your <strong>benefits</strong></p>' } },
  { id: 'break', type: 'page_break', data: {} },
  { id: 'terms', type: 'fine_print', data: { content: '<p>Indicative only</p>' } },
];
const meta = {
  recipients: [{ name: 'Maya Nkosi' }],
  subject: 'Annual review',
  signatories: [{ name: 'Elena Brown' }],
  date: '15 July 2026',
};

it('renders the bound client code and each dependant instead of sample values in the letter', () => {
  const bound: FormBlock[] = [
    {
      id: 'code',
      type: 'comb_input',
      data: { label: 'Client code', charCount: 3, key: 'profile.code', value: 'XXX' },
    },
    {
      id: 'family',
      type: 'repeater',
      data: {
        variableName: 'dependants',
        columns: [{ key: 'name', header: 'Dependant' }],
        emptyMessage: 'No dependants',
      },
    },
  ];
  const { container } = render(
    <LetterRenderer
      blocks={[...blocks, ...bound]}
      letterMeta={meta}
      data={{ profile: { code: 'ABC' }, dependants: [{ name: 'Ari' }, { name: 'Ria' }] }}
    />,
  );
  expect(container.textContent).toContain('Client codeABC');
  expect(container.textContent).toContain('DependantAriRia');
  expect(container.textContent).not.toContain('No dependants');
  expect(screen.getByText('Indicative only')).toBeTruthy();
  expect(screen.getByText('benefits').tagName).toBe('STRONG');
});

it('packages letterhead, compliance footer and formatted body into a named Word download', async () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:letter');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    },
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await exportLetterAsDocx(blocks, meta, 'Annual / review!');
  expect(click.mock.instances[0]).toHaveProperty('download', 'Annual_review.docx');
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(createObjectURL.mock.calls[0][0]);
  });
  const archive = new ZipReader(new Uint8ArrayReader(new Uint8Array(buffer)), {
    useWebWorkers: false,
  });
  try {
    const entries = await archive.getEntries();
    async function readXml(name: string) {
      const entry = entries.find((part) => part.filename === name);
      if (!entry || entry.directory) throw new Error('Missing document part ' + name);
      return new TextDecoder().decode(await entry.getData(new Uint8ArrayWriter()));
    }
    const document = await readXml('word/document.xml');
    for (const text of [
      'Maya Nkosi',
      'REVIEW',
      'benefits',
      'Indicative only',
      'Elena Brown',
      'w:pageBreakBefore',
    ])
      expect(document).toContain(text);
    expect(await readXml('word/header1.xml')).toContain('Independent Financial Advisory Services');
    expect(await readXml('word/footer1.xml')).toContain('FSP 54606');
  } finally {
    await archive.close();
  }
  await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:letter'));
});
