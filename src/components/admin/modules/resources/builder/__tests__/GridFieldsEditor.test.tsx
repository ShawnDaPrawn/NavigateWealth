import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GridFieldsEditor } from '../components/GridFieldsEditor';
import type { FieldGridData, FieldGridItem, FormBlock } from '../types';

/** The editor with the block held in state, as the inspector holds it. */
function renderEditor(fields: FieldGridItem[], columns: FieldGridData['columns'] = 2) {
  const saved: { data: FieldGridData } = { data: { columns, fields } };
  function Harness() {
    const [block, setBlock] = useState<FormBlock>({
      id: 'g1',
      type: 'field_grid',
      data: saved.data,
    } as FormBlock);
    return (
      <GridFieldsEditor
        block={block}
        onChange={(key, value) =>
          setBlock((current) => {
            const data = (
              typeof key === 'object'
                ? { ...current.data, ...key }
                : { ...current.data, [key]: value }
            ) as FieldGridData;
            saved.data = data;
            return { ...current, data };
          })
        }
      />
    );
  }
  render(<Harness />);
  return saved;
}

const keyBox = (n: number) =>
  screen.getByRole('textbox', { name: `Answer key for question ${n}` }) as HTMLInputElement;

describe('GridFieldsEditor', () => {
  it('makes the key of a new question from the whole label when the label is left', () => {
    const saved = renderEditor([{ label: 'Name', key: 'name' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Add a question' }));
    const label = screen.getByRole('textbox', { name: 'Question 2' });
    for (const typed of ['O', 'Oc', 'Occupation'])
      fireEvent.change(label, { target: { value: typed } });
    expect(keyBox(2).value).toBe('');
    fireEvent.blur(label);
    expect(keyBox(2).value).toBe('occupation');
    expect(saved.data.fields[1]).toEqual({ label: 'Occupation', key: 'occupation' });
  });

  it('follows a new question through a move before its label is typed', () => {
    const saved = renderEditor([{ label: 'Name', key: 'name' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Add a question' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move question 2 up' }));
    const label = screen.getByRole('textbox', { name: 'Question 1' });
    fireEvent.change(label, { target: { value: 'Title' } });
    fireEvent.blur(label);
    expect(saved.data.fields.map((f) => f.key)).toEqual(['title', 'name']);
  });

  it('keeps the key a saved question without one answers under', () => {
    // Its answers, and any show when rule, use field_<block>_<position>.
    const saved = renderEditor([{ label: 'Brand' }, { label: '' }]);
    expect(keyBox(1).placeholder).toBe('field_g1_0');
    for (const n of [1, 2]) {
      const label = screen.getByRole('textbox', { name: `Question ${n}` });
      fireEvent.focus(label);
      fireEvent.change(label, { target: { value: n === 1 ? 'Brand name' : 'Since' } });
      fireEvent.blur(label);
    }
    expect(saved.data.fields).toEqual([{ label: 'Brand name' }, { label: 'Since' }]);
  });

  it('keeps a key when the label changes later', () => {
    const saved = renderEditor([{ label: 'Full name', key: 'legalName' }]);
    const label = screen.getByRole('textbox', { name: 'Question 1' });
    fireEvent.change(label, { target: { value: 'Full legal name' } });
    fireEvent.blur(label);
    expect(saved.data.fields[0].key).toBe('legalName');
    expect(keyBox(1).value).toBe('legalName');
  });

  it('shows the key a field saves under, and lets it be changed', () => {
    const saved = renderEditor([{ label: 'ID number', key: 'idNumber' }]);
    fireEvent.change(keyBox(1), { target: { value: 'id number!' } });
    expect(saved.data.fields[0].key).toBe('idnumber');
  });

  it('keeps each answer with its question when questions move or go', () => {
    const saved = renderEditor([{ label: 'A' }, { label: 'B' }, { label: 'C', key: 'c' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Move question 2 up' }));
    expect(saved.data.fields).toEqual([
      { label: 'B', key: 'field_g1_1' },
      { label: 'A', key: 'field_g1_0' },
      { label: 'C', key: 'c' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove question 1' }));
    expect(saved.data.fields.map((f) => f.key)).toEqual(['field_g1_0', 'c']);
    expect(
      (screen.getByRole('button', { name: 'Move question 1 up' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Move question 2 down' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('moves focus with the question it moved', () => {
    renderEditor([{ label: 'A' }, { label: 'B' }, { label: 'C' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Move question 1 down' }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Move question 2 down' }),
    );
    // At the bottom, "down" is disabled, so focus stays on the question with "up".
    fireEvent.click(screen.getByRole('button', { name: 'Move question 2 down' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move question 3 up' }));
  });

  it('adds a question and puts the cursor in it', () => {
    const saved = renderEditor([{ label: 'A', key: 'a' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Add a question' }));
    expect(saved.data.fields).toHaveLength(2);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Question 2' }));
  });

  it('marks a question required and sets the questions per row', () => {
    const saved = renderEditor([{ label: 'A', key: 'a' }]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Required' }));
    expect(saved.data.fields[0].required).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '1' }));
    expect(saved.data.columns).toBe(1);
    expect(screen.getByRole('button', { name: '1' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('says when an answer fills from the client record, and can switch to typed', () => {
    const saved = renderEditor([{ label: 'First name', key: 'profile_first_name' }]);
    expect(screen.getByText('Filled from the client record')).toBeDefined();
    expect(screen.queryByRole('textbox', { name: 'Answer key for question 1' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Type the answer instead' }));
    expect(saved.data.fields[0].key).toBe('firstName');
    expect(keyBox(1).value).toBe('firstName');
  });

  it('makes a question a long answer, with the lines it has on paper, and back', () => {
    const saved = renderEditor([{ label: 'Adviser notes', key: 'adviserNotes' }]);
    const linesBox = () =>
      screen.queryByRole('textbox', { name: 'Lines for question 1' }) as HTMLInputElement | null;
    expect(linesBox()).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Long answer' }));
    expect(saved.data.fields[0]).toEqual({ label: 'Adviser notes', key: 'adviserNotes', lines: 4 });
    expect(linesBox()?.value).toBe('4');

    // "12" is typed through "1", which is not yet a number of lines.
    fireEvent.change(linesBox()!, { target: { value: '1' } });
    expect(saved.data.fields[0].lines).toBe(4);
    expect(linesBox()?.value).toBe('1');
    fireEvent.change(linesBox()!, { target: { value: '12' } });
    expect(saved.data.fields[0].lines).toBe(12);

    // Leaving the box on a figure that cannot stand puts the saved one back.
    fireEvent.change(linesBox()!, { target: { value: '' } });
    fireEvent.blur(linesBox()!);
    expect(linesBox()?.value).toBe('12');
    fireEvent.change(linesBox()!, { target: { value: '1' } });
    fireEvent.blur(linesBox()!);
    expect(linesBox()?.value).toBe('12');
    expect(saved.data.fields[0].lines).toBe(12);

    // Past the most a page holds, the box shows the most.
    fireEvent.change(linesBox()!, { target: { value: '500' } });
    expect(saved.data.fields[0].lines).toBe(30);
    expect(linesBox()?.value).toBe('30');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Long answer' }));
    expect(saved.data.fields[0].lines).toBeUndefined();
    expect(linesBox()).toBeNull();
  });
});
