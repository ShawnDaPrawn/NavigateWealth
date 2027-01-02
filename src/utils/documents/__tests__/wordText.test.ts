// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer';
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';
import { expect, it, vi } from 'vitest';
import { wordToText } from '../wordText';

// jsdom's own Blob cannot be read as a stream; a browser's can.
vi.stubGlobal('Blob', NodeBlob);
const blob = (bytes: Uint8Array) => new NodeBlob([bytes]) as unknown as Blob;
const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] });

it('reads the paragraphs of a Word document, and a table row as one line', async () => {
  const document = new Document({
    sections: [
      {
        children: [
          new Paragraph({ children: [new TextRun('Quote for '), new TextRun('Cedar & Maple')] }),
          new Table({
            rows: [new TableRow({ children: [cell('Premium'), cell('R1 480.50')] })],
          }),
          new Paragraph({ children: [new TextRun({ text: 'Valid 30 days', break: 1 })] }),
        ],
      },
    ],
  });
  const text = await wordToText(blob(new Uint8Array(await Packer.toBuffer(document))));
  expect(text.split('\n').filter(Boolean)).toEqual([
    'Quote for Cedar & Maple',
    'Premium | R1 480.50',
    'Valid 30 days',
  ]);
});

it('has nothing to say about a file that is not a Word document', async () => {
  expect(
    await wordToText(blob(new TextEncoder().encode('not a zip file at all, only words'))),
  ).toBe('');
});
