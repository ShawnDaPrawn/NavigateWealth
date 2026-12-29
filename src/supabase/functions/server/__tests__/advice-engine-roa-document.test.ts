/** What the two documents of a Record of Advice say, read back from the files. */
import { describe, expect, it } from 'vitest';
import { readPdfPages } from '@/test/pdfText';
import { createCanonicalRoAPdf } from '../advice-engine/advice-engine-roa-document-gen.ts';
import type { RoABrandKit } from '../advice-engine/advice-engine-roa-branding.ts';
import type { RoACompiledOutput } from '../advice-engine/advice-engine-roa-draft-types.ts';

const ink = { r: 0, g: 0, b: 0, hex: '000000' };
const kit = {
  entityName: 'Navigate Wealth',
  heading: ink,
  primary: ink,
  muted: ink,
  border: ink,
} as unknown as RoABrandKit;

const compiled = (content: string) =>
  ({
    version: 1,
    status: 'draft',
    client: null,
    adviser: null,
    generatedAt: '2026-12-29T01:40:55.824Z',
    scopeAndPurpose: 'Scope',
    documentSections: [],
    modules: [
      {
        title: 'New investment',
        summary: '',
        outputValues: [],
        disclosures: [],
        sections: [{ id: 'recommendation', title: 'Recommendation', content }],
      },
    ],
  }) as unknown as RoACompiledOutput;

const pdfOf = async (content: string) =>
  (await readPdfPages((await createCanonicalRoAPdf(compiled(content), kit)).slice().buffer)).join(
    ' ',
  );

describe('the PDF', () => {
  it('is made whatever signs a model writes', async () => {
    // The document failed as a whole: "WinAnsi cannot encode "≥"".
    expect(await pdfOf('Growth ≥ 5% → a non\u2011guaranteed return of −2% to 8%')).toContain(
      'Growth >= 5% -> a non-guaranteed return of -2% to 8%',
    );
  });
});
