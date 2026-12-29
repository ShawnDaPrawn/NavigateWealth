import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { DRAWN_ONLINE, leftOutOnline } from '../onlineBlocks';

it.each([
  'src/components/admin/modules/resources/builder/InteractiveFormRenderer.tsx',
  'src/site/sections/RequestCompletionBlocks.tsx',
])('is what %s draws', (page) => {
  const source = readFileSync(page, 'utf8');
  const [, drawn] = source.split('switch (block.type) {');
  const kinds = [...drawn.matchAll(/^\s+case '(\w+)':/gm)].map((found) => found[1]);
  expect(kinds.sort()).toEqual([...DRAWN_ONLINE].sort());
});

it('names what a form only prints, inside a section too, and each kind once', () => {
  const section = (...blocks: object[]) => ({ type: 'container', data: { blocks } });
  expect(
    leftOutOnline([
      { type: 'text' },
      { type: 'bank_details' },
      section({ type: 'address_block' }, { type: 'bank_details' }, section({ type: 'comb_input' })),
      { type: 'container' },
      // The office's own checks, which are not for the client.
      { type: 'office_use' },
    ]),
  ).toEqual(['bank_details', 'address_block', 'comb_input']);
  expect(leftOutOnline([])).toEqual([]);
});
