import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@/test/utils';
import { PropertiesPanel } from '../PropertiesPanel';
import type { FormBlock } from '../types';

const heading: FormBlock = {
  id: 'title',
  type: 'section_header',
  data: { number: '1', title: 'Member details' },
};
function section(id: string): FormBlock {
  return {
    id,
    type: 'container',
    data: { conditionVariable: 'answer', conditionValue: 'Yes', blocks: [heading] },
  };
}

describe('PropertiesPanel editor lifecycle', () => {
  it('keeps a nested editor open while typing but isolates other blocks and selections', () => {
    const update = vi.fn();
    const panel = (block: FormBlock | null) => (
      <PropertiesPanel block={block} onUpdate={update} onDelete={vi.fn()} />
    );
    const { rerender } = render(panel(section('a')));
    fireEvent.click(screen.getByText('Section Header'));
    fireEvent.change(screen.getByDisplayValue('Member details'), {
      target: { value: 'Applicant' },
    });
    expect(update).toHaveBeenCalledWith('a', {
      ...section('a').data,
      blocks: [{ ...heading, data: { ...heading.data, title: 'Applicant' } }],
    });
    rerender(panel({ ...section('a'), data: update.mock.calls[0][1] }));
    expect(screen.getByDisplayValue('Applicant')).toBeTruthy();
    rerender(panel(section('b')));
    expect(screen.queryByDisplayValue('Member details')).toBeNull();
    rerender(panel(heading));
    expect(screen.getByDisplayValue('Member details')).toBeTruthy();
    rerender(panel(null));
    expect(screen.getByRole('complementary', { name: 'This form' })).toBeTruthy();
    rerender(panel(section('a')));
    expect(screen.queryByDisplayValue('Member details')).toBeNull();
  });
});

describe('PropertiesPanel show when', () => {
  const smoker: FormBlock = {
    id: 'q',
    type: 'radio_options',
    data: { label: 'Do you smoke?', options: ['Yes', 'No'], key: 'smoker' },
  };
  const note: FormBlock = { id: 'n', type: 'text', data: { content: '<p>Smoker cover</p>' } };

  it("saves a rule through onUpdateRule, choosing from the form's own questions", () => {
    const onUpdateRule = vi.fn();
    render(
      <PropertiesPanel
        block={note}
        blocks={[smoker, note]}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onUpdateRule={onUpdateRule}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show when' }));
    expect(screen.getByText('Always shown.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a rule' }));
    expect(onUpdateRule).toHaveBeenCalledWith('n', {
      matchAny: false,
      conditions: [{ fieldKey: '', operator: 'equals', value: '' }],
    });
  });

  it('reads a rule an earlier builder kept in data.__visibilityRule, in plain words', () => {
    const legacy: FormBlock = {
      ...note,
      data: {
        ...note.data,
        __visibilityRule: {
          matchAny: false,
          conditions: [{ fieldKey: 'smoker', operator: 'equals', value: 'Yes' }],
        },
      },
    };
    render(
      <PropertiesPanel
        block={legacy}
        blocks={[smoker, legacy]}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onUpdateRule={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show when' }));
    expect(screen.getByText('Shown when Do you smoke? is “Yes”.')).toBeTruthy();
  });

  it('names the block and the section it sits in', () => {
    const heading: FormBlock = {
      id: 'h',
      type: 'section_header',
      data: { number: '2.', title: 'Lifestyle' },
    };
    render(
      <PropertiesPanel
        block={smoker}
        blocks={[heading, smoker]}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Single choice' })).toBeTruthy();
    expect(screen.getByText('Section 2 · Lifestyle')).toBeTruthy();
  });
});
