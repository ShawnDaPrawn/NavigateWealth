import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AnswerSelect } from '../AnswerSelect';
import { GENDER_OPTIONS } from '../../../../shared/client-profile';

function show(answer: unknown) {
  const onChange = vi.fn();
  render(
    <AnswerSelect
      id="gender"
      options={GENDER_OPTIONS}
      answer={answer}
      onChange={onChange}
      placeholder="Select gender"
    />,
  );
  return { box: screen.getByRole('combobox'), onChange };
}

describe('AnswerSelect', () => {
  it.each(['Female', 'female', ' FEMALE '])('shows an answer stored as "%s"', (stored) => {
    expect(show(stored).box.textContent).toBe('Female');
  });

  it('asks for an answer when there is none', () => {
    expect(show(undefined).box.textContent).toBe('Select gender');
  });

  it('shows an answer that is not on the list, and keeps it as a choice', () => {
    const { box } = show('Non-binary');
    expect(box.textContent).toBe('Non-binary');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Male',
      'Female',
      'Other',
      'Prefer not to say',
      'Non-binary',
    ]);
  });

  it('stores the code of the choice', () => {
    const { box, onChange } = show('Female');
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: 'Male' }));
    expect(onChange).toHaveBeenCalledWith('male');
  });
});
