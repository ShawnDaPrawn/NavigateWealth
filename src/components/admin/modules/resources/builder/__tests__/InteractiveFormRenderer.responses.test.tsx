import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { InteractiveFormRenderer } from '../InteractiveFormRenderer';
import type { FormBlock } from '../types';

function form(blocks: FormBlock[], initial: Record<string, unknown> = {}, readOnly = false) {
  const change = vi.fn();
  function Answers() {
    const [responses, setResponses] = useState(initial);
    return (
      <InteractiveFormRenderer
        blocks={blocks}
        responses={responses}
        readOnly={readOnly}
        onChange={(key, value) => {
          change(key, value);
          setResponses((prev) => ({ ...prev, [key]: value }));
        }}
      />
    );
  }
  render(<Answers />);
  return change;
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const fill = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const columns = [
  { header: 'Description', key: 'item', width: '65%' },
  { header: 'Value', key: 'amount' },
];
function list(variableName: string, userPopulated: boolean, emptyMessage?: string): FormBlock {
  const data = { variableName, columns, userPopulated, emptyMessage, title: 'Current assets' };
  return { id: variableName, type: 'repeater', data };
}

describe('interactive lists', () => {
  it('initialises all columns, edits one row at a time and renumbers surviving rows', () => {
    const change = form([list('assets', true)]);
    expect(screen.getByText(/No items yet/)).toBeTruthy();
    click('Add Row');
    expect(change).toHaveBeenLastCalledWith('assets', [{ item: '', amount: '' }]);
    fill(screen.getByPlaceholderText('Description'), 'Cash');
    click('Add Row');
    fill(screen.getAllByPlaceholderText('Description')[1], 'Shares');
    fill(screen.getAllByPlaceholderText('Value')[1], '300');
    expect(change).toHaveBeenLastCalledWith('assets', [
      { item: 'Cash', amount: '' },
      { item: 'Shares', amount: '300' },
    ]);
    click('Remove row 1');
    expect(change).toHaveBeenLastCalledWith('assets', [{ item: 'Shares', amount: '300' }]);
    expect(screen.queryByRole('button', { name: 'Remove row 2' })).toBeNull();
    click('Remove row 1');
    expect(change).toHaveBeenLastCalledWith('assets', []);
  });

  it('starts empty when its name is a detail of the client, which holds text', () => {
    const change = form([list('profile_total_assets', true)], {
      profile_total_assets: 'R1,000,000.00',
    });
    expect(screen.getByText(/No items yet/)).toBeTruthy();
    click('Add Row');
    expect(change).toHaveBeenLastCalledWith('profile_total_assets', [{ item: '', amount: '' }]);
  });

  it.each([true, false])(
    'shows values without editing in a locked or bound list (readOnly=%s)',
    (readOnly) => {
      const rows = [{ item: 'Cash', amount: 0 }, { item: 'Pension' }];
      form([list('assets', readOnly)], { assets: rows }, readOnly);
      expect(screen.getByText('Current assets')).toBeTruthy();
      expect(screen.getByRole('cell', { name: '0' })).toBeTruthy();
      expect(screen.getByRole('cell', { name: 'Pension' })).toBeTruthy();
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
    },
  );

  it('uses separate empty messages for imported lists and an editable list', () => {
    form([
      list('assets', false, 'No holdings on file'),
      list('loans', false),
      list('extras', true, 'Add a holding'),
    ]);
    expect(screen.getByText('No holdings on file')).toBeTruthy();
    expect(screen.getByText('No items')).toBeTruthy();
    expect(screen.getByText('Add a holding')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});

describe('conditional questions', () => {
  it.each([
    ['equals', 0, true],
    ['not_equals', 0, false],
    ['not_equals', 2, true],
    ['exists', 0, true],
    ['exists', '', false],
    ['exists', null, false],
    ['exists', undefined, false],
    ['not_exists', 0, false],
    ['not_exists', '', true],
    ['not_exists', null, true],
    ['not_exists', undefined, true],
  ] as const)(
    'evaluates %s for %s without treating zero as missing',
    (conditionOperator, count, shown) => {
      const blocks = [{ id: 'child', type: 'text', data: { content: 'Dependent details' } }];
      const data = { conditionOperator, conditionVariable: 'count', conditionValue: '0', blocks };
      form([{ id: 'dependents', type: 'container', data }], { count });
      expect(Boolean(screen.queryByText('Dependent details'))).toBe(shown);
    },
  );

  it('combines the parent condition and a child rule as answers change', () => {
    const child: FormBlock = {
      id: 'notes',
      type: 'field_grid',
      data: { columns: 1, fields: [{ label: 'Extra details', lines: 4 }] },
      visibilityRule: {
        matchAny: false,
        conditions: [{ fieldKey: 'comp_review', operator: 'equals', value: 'Yes' }],
      },
    };
    const goal = { label: 'Goal', options: ['Save', 'Invest'], layout: 'horizontal' };
    const review = {
      id: 'review',
      type: 'compliance_question',
      data: { question: 'Any changes?', showDetails: false },
    };
    const group = {
      conditionVariable: 'radio_goal',
      conditionValue: 'Invest',
      blocks: [review, child],
    };
    const change = form([
      { id: 'goal', type: 'radio_options', data: goal },
      { id: 'group', type: 'container', data: group },
    ]);
    expect(screen.queryByText('Any changes?')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Invest' }));
    expect(screen.queryByLabelText('Extra details')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    fill(screen.getByLabelText('Extra details'), 'New role');
    expect(change.mock.calls).toEqual([
      ['radio_goal', 'Invest'],
      ['comp_review', 'Yes'],
      ['field_notes_0', 'New role'],
    ]);
    fireEvent.click(screen.getByRole('radio', { name: 'Save' }));
    expect(screen.queryByText('Any changes?')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Invest' }));
    expect(screen.getByDisplayValue('New role')).toBeTruthy();
  });
});

it('only takes a witness signature in edit mode, preserving the client signature', () => {
  const signatories = [
    { key: 'client', label: 'Client' },
    { key: '', label: 'Witness' },
  ];
  const blocks: FormBlock[] = [
    { id: 'sign', type: 'signature', data: { showDate: true, signatories } },
  ];
  const prompt = vi.spyOn(window, 'prompt').mockReturnValue('Sam Test');
  try {
    const props = { blocks, responses: { client: 'Lee Sample' }, onChange: vi.fn() };
    const view = render(<InteractiveFormRenderer {...props} readOnly />);
    expect(screen.getByText('Lee Sample')).toBeTruthy();
    fireEvent.click(screen.getByText('Click to Sign'));
    expect(prompt).not.toHaveBeenCalled();
    expect(props.onChange).not.toHaveBeenCalled();
    view.rerender(<InteractiveFormRenderer {...props} />);
    fireEvent.click(screen.getByText('Click to Sign'));
    expect(props.onChange).toHaveBeenCalledWith('sig_sign_1', 'Sam Test');
  } finally {
    prompt.mockRestore();
  }
});
