import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { QuoteFormField } from '../../types';
import { QuoteFormFields } from '../QuoteFormFields';

const fields: QuoteFormField[] = [
  { id: 'occupation', label: 'Occupation', type: 'text', required: true },
  { id: 'income', label: 'Monthly income', type: 'currency' },
  { id: 'children', label: 'Children', type: 'number' },
  { id: 'smoker', label: 'Smoker', type: 'select', options: [{ value: 'no', label: 'No' }] },
];

/** The label of a dropdown pointed at an id that nothing had. */
it('names every kind of field by its label', () => {
  const onChange = vi.fn();
  render(<QuoteFormFields fields={fields} values={{ smoker: 'no' }} onChange={onChange} />);
  for (const { label } of fields) expect(screen.getByLabelText(new RegExp(label))).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Smoker' }).textContent).toBe('No');
  fireEvent.change(screen.getByLabelText('Monthly income'), { target: { value: '45000' } });
  expect(onChange).toHaveBeenCalledWith('income', '45,000');
});
