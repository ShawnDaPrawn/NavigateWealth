import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { FormBlock } from '../../types';
import { useBlockOperations } from '../useBlockOperations';
import { useUndoRedo } from '../useUndoRedo';

vi.mock('@/utils/api', () => ({ api: {} }));

const lead: FormBlock = { id: 'lead', type: 'text', data: { content: 'Start' } };
const condition = { conditionVariable: 'retired', conditionValue: 'Yes' };
const section: FormBlock = { id: 'section', type: 'container', data: condition };
const grid = { columns: 1, fields: [{ label: 'Pension' }] };
const question: FormBlock = { id: 'amount', type: 'field_grid', data: grid };
const rule: FormBlock['visibilityRule'] = {
  matchAny: false,
  conditions: [{ fieldKey: 'retired', operator: 'equals', value: 'Yes' }],
};

function editor(initial: FormBlock[], selected: string | null = null) {
  return renderHook(() => {
    const history = useUndoRedo(initial);
    const [selectedBlockId, setSelectedBlockId] = useState(selected);
    const ops = useBlockOperations({
      setBlocks: history.set,
      setBlocksMerged: history.setWithMerge,
      selectedBlockId,
      setSelectedBlockId,
    });
    return { ...ops, ...history, selectedBlockId, ids: history.state.map((b) => b.id) };
  }).result;
}

describe('form builder edits with undo history', () => {
  it('inserts after the selected block, selects the insertion and clears selection only on its removal', () => {
    const edit = editor([lead, question], lead.id);
    act(() => edit.current.handleAddBlock('text'));
    const created = edit.current.state[1];
    expect(created.data.content).toContain('Enter your text');
    expect(edit.current.ids).toEqual(['lead', created.id, 'amount']);
    expect(edit.current.selectedBlockId).toBe(created.id);
    act(() => edit.current.handleDeleteBlock(lead.id));
    expect(edit.current.selectedBlockId).toBe(created.id);
    act(() => edit.current.handleDeleteBlock(created.id));
    expect(edit.current.selectedBlockId).toBeNull();
    expect(edit.current.state).toEqual([question]);
    act(() => edit.current.undo());
    expect(edit.current.state).toEqual([created, question]);
  });

  it.each([null, 'removed'])(
    'appends for an absent selection (%s) and honours explicit drop positions',
    (selected) => {
      const edit = editor([lead], selected);
      act(() => edit.current.handleAddBlock('signature'));
      act(() => edit.current.handleAddToolboxBlock('section_header', 0));
      act(() => edit.current.handleAddToolboxBlock('page_break', 99));
      const types = edit.current.state.map((b) => b.type);
      expect(types).toEqual(['section_header', 'text', 'signature', 'page_break']);
      expect(edit.current.selectedBlockId).toBe(edit.current.state[3].id);
    },
  );

  it('merges consecutive typing into one undo step, separate from adding and clearing a rule', () => {
    const edit = editor([lead, question]);
    act(() => {
      edit.current.handleUpdateBlock('lead', { content: 'A' });
      edit.current.handleUpdateBlock('lead', { content: 'Advice' });
      edit.current.handleUpdateRule('lead', rule);
    });
    expect(edit.current.historySize).toBe(2);
    expect(edit.current.state[0]).toMatchObject({
      visibilityRule: rule,
      data: { content: 'Advice' },
    });
    act(() => edit.current.undo());
    expect(edit.current.state[0].visibilityRule).toBeUndefined();
    expect(edit.current.state[0].data.content).toBe('Advice');
    act(() => edit.current.undo());
    expect(edit.current.state).toEqual([lead, question]);
    act(() => {
      edit.current.redo();
      edit.current.redo();
    });
    act(() => edit.current.handleUpdateRule('lead', undefined));
    expect(edit.current.state[0].visibilityRule).toBeUndefined();
    expect(edit.current.state[1]).toBe(question);
  });

  it('supports keyboard moves and drag reordering without wrapping at the ends', () => {
    const edit = editor([lead, section, question]);
    act(() => {
      edit.current.handleMoveBlock('lead', 'up');
      edit.current.handleMoveBlock('amount', 'down');
      edit.current.handleMoveBlock('missing', 'up');
    });
    expect(edit.current.ids).toEqual(['lead', 'section', 'amount']);
    act(() => edit.current.handleMoveBlock('amount', 'up'));
    expect(edit.current.ids).toEqual(['lead', 'amount', 'section']);
    act(() => edit.current.handleMoveBlock('lead', 'down'));
    expect(edit.current.ids).toEqual(['amount', 'lead', 'section']);
    act(() => edit.current.handleReorderBlocks(2, 0));
    expect(edit.current.ids).toEqual(['section', 'amount', 'lead']);
    act(() => edit.current.handleReorderBlocks(1, 1));
    act(() => edit.current.undo());
    expect(edit.current.ids).toEqual(['amount', 'lead', 'section']);
  });

  it('moves a question into a conditional section and adds a new child without losing the condition', () => {
    const edit = editor([lead, section, question]);
    act(() => edit.current.handleMoveBlockToContainer('amount', 'section'));
    expect(edit.current.ids).toEqual(['lead', 'section']);
    expect(edit.current.selectedBlockId).toBe('section');
    act(() => edit.current.handleAddBlockToContainer('text', 'section'));
    expect(edit.current.state[1].data).toMatchObject({
      ...section.data,
      blocks: [question, { type: 'text' }],
    });
    act(() => edit.current.undo());
    expect(edit.current.state[1].data.blocks).toEqual([question]);
    act(() => edit.current.undo());
    expect(edit.current.state).toEqual([lead, section, question]);
  });

  it.each(['page_break', 'repeater', 'container'] as const)(
    'keeps %s out of a nested section',
    (type) => {
      const blocks: FormBlock[] = [section, { id: 'other', type, data: {} }];
      const edit = editor(blocks);
      act(() => {
        edit.current.handleAddBlockToContainer(type, 'section');
        edit.current.handleMoveBlockToContainer('other', 'section');
        edit.current.handleMoveBlockToContainer('section', 'section');
        edit.current.handleMoveBlockToContainer('gone', 'section');
      });
      expect(edit.current.state).toEqual(blocks);
    },
  );

  it('duplicates an entire conditional section as one undo step with independent answer keys', () => {
    const original = {
      ...section,
      data: { ...condition, blocks: [question] },
      visibilityRule: rule,
    };
    const edit = editor([original, lead]);
    act(() => edit.current.handleDuplicateBlock('missing'));
    expect(edit.current.state).toEqual([original, lead]);
    act(() => edit.current.handleDuplicateBlock('section'));
    const copy = edit.current.state[1];
    expect(copy.id).not.toBe(section.id);
    expect(copy.visibilityRule).toEqual(rule);
    expect((copy.data.blocks as FormBlock[])[0].id).not.toBe(question.id);
    expect(edit.current.state[2]).toBe(lead);
    act(() => edit.current.undo());
    expect(edit.current.state).toEqual([original, lead]);
  });
});
