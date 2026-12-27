import { describe, expect, it } from 'vitest';
import {
  activeRule,
  collectAnswerFields,
  evaluateVisibility,
  isBlockVisible,
  ruleText,
  storedRule,
  withRule,
  type RuledBlock,
  type VisibilityRule,
} from '../blockVisibility';

const smokerRule: VisibilityRule = {
  matchAny: false,
  conditions: [{ fieldKey: 'smoker', operator: 'equals', value: 'Yes' }],
};

function block(partial: Partial<RuledBlock> = {}): RuledBlock {
  return { id: 'b1', type: 'text', data: {}, ...partial };
}

describe('block visibility rules', () => {
  it('shows a block with no rule', () => {
    expect(isBlockVisible(block(), {})).toBe(true);
  });

  it('applies a rule saved on the block', () => {
    const b = block({ visibilityRule: smokerRule });
    expect(isBlockVisible(b, { smoker: 'Yes' })).toBe(true);
    expect(isBlockVisible(b, { smoker: 'No' })).toBe(false);
    expect(isBlockVisible(b, {})).toBe(false);
  });

  it('reads a rule the early builder kept in data.__visibilityRule', () => {
    const b = block({ data: { __visibilityRule: smokerRule } });
    expect(storedRule(b)).toEqual(smokerRule);
    expect(isBlockVisible(b, { smoker: 'No' })).toBe(false);
  });

  it('prefers the block-level rule over the legacy copy', () => {
    const other: VisibilityRule = {
      matchAny: false,
      conditions: [{ fieldKey: 'smoker', operator: 'equals', value: 'No' }],
    };
    const b = block({ visibilityRule: other, data: { __visibilityRule: smokerRule } });
    expect(isBlockVisible(b, { smoker: 'No' })).toBe(true);
  });

  it('ignores conditions that name no question yet, so a rule being written hides nothing', () => {
    const b = block({
      visibilityRule: { matchAny: false, conditions: [{ fieldKey: '', operator: 'not_empty' }] },
    });
    expect(activeRule(b)).toBeUndefined();
    expect(isBlockVisible(b, {})).toBe(true);
  });

  it('keeps a cleared numeric answer different from zero', () => {
    const underAge: VisibilityRule = {
      matchAny: false,
      conditions: [{ fieldKey: 'age', operator: 'less_than', value: 18 }],
    };
    for (const age of [undefined, null, '', '  ', 18, '19'])
      expect(evaluateVisibility(underAge, { age })).toBe(false);
    for (const age of [0, '0', 17]) expect(evaluateVisibility(underAge, { age })).toBe(true);
    expect(
      evaluateVisibility(
        {
          matchAny: false,
          conditions: [{ fieldKey: 'amount', operator: 'greater_than', value: -1 }],
        },
        { amount: '' },
      ),
    ).toBe(false);
  });

  it('matches all or any conditions', () => {
    const all: VisibilityRule = {
      matchAny: false,
      conditions: [
        { fieldKey: 'a', operator: 'not_empty' },
        { fieldKey: 'b', operator: 'greater_than', value: 60 },
      ],
    };
    expect(evaluateVisibility(all, { a: 'x', b: '61' })).toBe(true);
    expect(evaluateVisibility(all, { a: 'x', b: '59' })).toBe(false);
    expect(evaluateVisibility({ ...all, matchAny: true }, { a: 'x', b: '59' })).toBe(true);
  });

  it('compares contains without case and blank with whitespace', () => {
    expect(
      evaluateVisibility(
        { matchAny: false, conditions: [{ fieldKey: 'n', operator: 'contains', value: 'trust' }] },
        { n: 'Family Trust' },
      ),
    ).toBe(true);
    expect(
      evaluateVisibility(
        { matchAny: false, conditions: [{ fieldKey: 'n', operator: 'is_empty' }] },
        { n: '   ' },
      ),
    ).toBe(true);
  });

  it('lists every answer a rule can read, with the keys the fill view writes', () => {
    const fields = collectAnswerFields([
      block({
        id: 'g',
        type: 'field_grid',
        data: { fields: [{ label: 'Full name', key: 'client.name' }, { label: 'Smoker' }] },
      }),
      block({
        id: 'r',
        type: 'radio_options',
        data: { label: 'Marital status', options: ['Single', 'Married'] },
      }),
      block({
        id: 'c',
        type: 'container',
        data: {
          blocks: [
            block({
              id: 'q',
              type: 'compliance_question',
              data: { question: 'Are you a PEP?', key: 'pep' },
            }),
          ],
        },
      }),
    ]);
    expect(fields).toEqual([
      { key: 'client.name', label: 'Full name', blockId: 'g' },
      { key: 'field_g_1', label: 'Smoker', blockId: 'g' },
      { key: 'radio_r', label: 'Marital status', options: ['Single', 'Married'], blockId: 'r' },
      { key: 'pep', label: 'Are you a PEP?', options: ['Yes', 'No'], blockId: 'q' },
    ]);
  });

  it('reads a rule in plain words', () => {
    const fields = [{ key: 'smoker', label: 'Smoker', blockId: 'g' }];
    expect(ruleText(smokerRule, fields)).toBe('Shown when Smoker is “Yes”');
    expect(
      ruleText(
        {
          matchAny: true,
          conditions: [
            { fieldKey: 'smoker', operator: 'not_empty' },
            { fieldKey: 'age', operator: 'greater_than', value: 60 },
          ],
        },
        fields,
      ),
    ).toBe('Shown when Smoker is answered or age is more than 60');
  });

  it('saves a rule on the block and drops the legacy copy', () => {
    const b = block({ data: { content: 'x', __visibilityRule: smokerRule } });
    const saved = withRule(b, smokerRule);
    expect(saved.visibilityRule).toEqual(smokerRule);
    expect(saved.data).toEqual({ content: 'x' });
    const cleared = withRule(saved, undefined);
    expect('visibilityRule' in cleared).toBe(false);
  });
});
