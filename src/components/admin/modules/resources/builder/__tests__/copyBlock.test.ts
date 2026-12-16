import { describe, expect, it } from 'vitest';
import { copyBlock } from '../formBuilderModel';
import type { FormBlock } from '../types';

const ids = (block: FormBlock): string[] => [
  block.id,
  ...((block.data?.blocks as FormBlock[] | undefined) ?? []).flatMap(ids),
];

describe('copyBlock', () => {
  it('gives the copy and every block inside it a new id', () => {
    const original: FormBlock = {
      id: 'c1',
      type: 'container',
      data: {
        title: 'If a smoker',
        blocks: [
          { id: 'r1', type: 'radio_options', data: { label: 'Smoker', options: ['Yes', 'No'] } },
          {
            id: 'c2',
            type: 'container',
            data: { blocks: [{ id: 'g1', type: 'field_grid', data: { columns: 2, fields: [] } }] },
          },
        ],
      },
      visibilityRule: {
        matchAny: false,
        conditions: [{ fieldKey: 'smoker', operator: 'equals', value: 'Yes' }],
      },
    };
    const before = JSON.stringify(original);
    const copy = copyBlock(original);

    const copied = ids(copy);
    expect(copied).toHaveLength(4);
    expect(new Set(copied).size).toBe(4);
    expect(copied.filter((id) => ids(original).includes(id))).toEqual([]);
    expect(copy.data.title).toBe('If a smoker');
    expect(copy.visibilityRule).toEqual(original.visibilityRule);
    expect(copy.visibilityRule).not.toBe(original.visibilityRule);
    expect(JSON.stringify(original)).toBe(before);
  });
});
