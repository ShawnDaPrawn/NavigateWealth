/**
 * The builder's Print view: the form as it prints, completed with the Fill
 * view's test answers, or blank without any.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PrintView } from '../shell/PrintView';
import { givenAnswers } from '../shell/testAnswers';
import type { FormBlock } from '../types';

const blocks = [
  { id: 'q1', type: 'compliance_question', data: { question: 'Are you a PEP?' } },
  {
    id: 'g1',
    type: 'field_grid',
    data: { columns: 1, fields: [{ label: 'Position held', key: 'position' }] },
    visibilityRule: {
      matchAny: false,
      conditions: [{ fieldKey: 'comp_q1', operator: 'equals', value: 'Yes' }],
    },
  },
] as unknown as FormBlock[];

const show = (responses: Record<string, unknown>) => {
  const onFill = vi.fn();
  const onClear = vi.fn();
  const view = render(
    <PrintView
      title="Health check"
      blocks={blocks}
      responses={responses}
      onFill={onFill}
      onClear={onClear}
    />,
  );
  const page = view.container.querySelector('.pdf-viewport') as HTMLElement;
  return { ...view, page, onFill, onClear };
};

describe('the Print view', () => {
  it('prints the blank form, every question in, until the form is answered', () => {
    const { page, onFill } = show({ comp_q1: '' });
    expect(screen.getByText('The blank form, every question in.')).toBeTruthy();
    expect(page.textContent).toContain('Position held');
    expect(screen.queryByRole('button', { name: 'Clear answers' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fill it in' }));
    expect(onFill).toHaveBeenCalled();
  });

  it('prints a completed copy, leaving out the questions the answers skip', () => {
    const { page, onFill, onClear } = show({ comp_q1: 'No' });
    expect(screen.getByText('A completed copy, with your 1 test answer.')).toBeTruthy();
    expect(page.textContent).not.toContain('Position held');
    fireEvent.click(screen.getByRole('button', { name: 'Change answers' }));
    expect(onFill).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear answers' }));
    expect(onClear).toHaveBeenCalled();
  });

  it('counts the answers in the plural', () => {
    show({ comp_q1: 'Yes', position: 'Councillor' });
    expect(screen.getByText('A completed copy, with your 2 test answers.')).toBeTruthy();
  });

  // Found in the browser: the PDF viewer's grey frame showed around the page.
  it('puts the page on the builder’s paper, not in the PDF viewer’s grey frame', () => {
    const { page } = show({});
    const column = page.closest('.nw-print-view');
    expect(column).not.toBeNull();
    const styles = Array.from(column?.querySelectorAll('style') ?? []).map((s) => s.textContent);
    expect(styles.join('\n')).toMatch(
      /\.nw-print-view \.pdf-viewport \{[^}]*background: transparent/,
    );
  });

  // Found in the browser at 360px: `flex-1` set the text's basis to nothing, so
  // it squeezed into a narrow column beside the buttons instead of wrapping.
  it('lets its note take a line of its own on a phone, the buttons below it', () => {
    show({});
    const note = screen.getByText('The blank form, every question in.').closest('p');
    expect(note?.className).toContain('basis-60');
    expect(note?.className.split(' ')).not.toContain('flex-1');
  });
});

describe('the test answers', () => {
  it('count text typed, an option chosen, a box ticked and a row added', () => {
    const answers = givenAnswers({
      name: 'Thabo',
      blank: '  ',
      ticked: true,
      unticked: false,
      rows: [{ name: 'Lebo' }],
      noRows: [],
      cancelled: null,
      age: 42,
    });
    expect(answers.map(([key]) => key)).toEqual(['name', 'ticked', 'rows', 'age']);
  });
});
