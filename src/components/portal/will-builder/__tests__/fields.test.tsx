/**
 * The questionnaire's fields: a labelled question, a choice from cards, a
 * yes or no, a line of text and a longer note.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/fields.test.tsx
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ChoiceCards, LongTextQuestion, Question, TextQuestion, YesNoQuestion } from '../fields';

describe('ChoiceCards', () => {
  const options = [
    { value: 'burial', label: 'Burial' },
    { value: 'cremation', label: 'Cremation', hint: 'With a service at home.' },
  ] as const;

  it('is a named group of radio buttons, one of them chosen', () => {
    render(
      <ChoiceCards label="Your funeral" options={options} value="cremation" onChange={vi.fn()} />,
    );
    const group = within(screen.getByRole('group', { name: 'Your funeral' }));
    expect(group.getAllByRole('radio')).toHaveLength(2);
    expect((group.getByLabelText(/Cremation/) as HTMLInputElement).checked).toBe(true);
    expect((group.getByLabelText('Burial') as HTMLInputElement).checked).toBe(false);
    expect(group.getByText('With a service at home.')).toBeTruthy();
  });

  it('has nothing chosen while the question is unanswered', () => {
    render(<ChoiceCards label="Your funeral" options={options} value="" onChange={vi.fn()} />);
    expect(
      screen.getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked),
    ).toBe(true);
  });

  it('gives the value of the card pressed', () => {
    const onChange = vi.fn();
    render(<ChoiceCards label="Your funeral" options={options} value="" onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Burial'));
    expect(onChange).toHaveBeenCalledWith('burial');
  });

  it('says what is still open, as an alert', () => {
    render(
      <ChoiceCards
        label="Your funeral"
        options={options}
        value=""
        onChange={vi.fn()}
        message="Choose one."
      />,
    );
    expect(screen.getByRole('alert').textContent).toBe('Choose one.');
  });

  it('keeps two groups apart: choosing in one leaves the other alone', () => {
    render(
      <>
        <ChoiceCards label="First" options={options} value="burial" onChange={vi.fn()} />
        <ChoiceCards label="Second" options={options} value="cremation" onChange={vi.fn()} />
      </>,
    );
    const names = screen.getAllByRole('radio').map((radio) => (radio as HTMLInputElement).name);
    expect(new Set(names).size).toBe(2);
  });
});

describe('YesNoQuestion', () => {
  it('shows the answer given, or none', () => {
    const { rerender } = render(
      <YesNoQuestion label="A co-executor?" value={null} onChange={vi.fn()} />,
    );
    expect((screen.getByLabelText('Yes') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('No') as HTMLInputElement).checked).toBe(false);
    rerender(<YesNoQuestion label="A co-executor?" value={false} onChange={vi.fn()} />);
    expect((screen.getByLabelText('No') as HTMLInputElement).checked).toBe(true);
  });

  it('answers true or false', () => {
    const onChange = vi.fn();
    render(<YesNoQuestion label="A co-executor?" value={null} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Yes'));
    fireEvent.click(screen.getByLabelText('No'));
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });
});

describe('TextQuestion', () => {
  it('is a labelled field that gives what is typed and stops at its length', () => {
    const onChange = vi.fn();
    render(
      <TextQuestion
        label="Your full name"
        hint="As it is on your ID."
        value="Thandi"
        onChange={onChange}
        maxLength={120}
      />,
    );
    const field = screen.getByLabelText('Your full name') as HTMLInputElement;
    expect(field.value).toBe('Thandi');
    expect(field.maxLength).toBe(120);
    expect(screen.getByText('As it is on your ID.')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'Thandi Mokoena' } });
    expect(onChange).toHaveBeenCalledWith('Thandi Mokoena');
  });

  it('marks the field and says why when it is still open', () => {
    render(
      <TextQuestion
        label="Your full name"
        value=""
        onChange={vi.fn()}
        maxLength={120}
        message="Give your full name."
      />,
    );
    expect(screen.getByLabelText('Your full name').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Give your full name.');
  });

  it('can be a date', () => {
    render(
      <TextQuestion
        label="Date of birth"
        value="1980-01-01"
        onChange={vi.fn()}
        maxLength={10}
        type="date"
      />,
    );
    expect((screen.getByLabelText('Date of birth') as HTMLInputElement).type).toBe('date');
  });
});

describe('LongTextQuestion', () => {
  it('is a labelled note that gives what is typed', () => {
    const onChange = vi.fn();
    render(<LongTextQuestion label="Your address" value="" onChange={onChange} maxLength={300} />);
    const field = screen.getByLabelText('Your address') as HTMLTextAreaElement;
    expect(field.tagName).toBe('TEXTAREA');
    expect(field.maxLength).toBe(300);
    fireEvent.change(field, { target: { value: '12 Jacaranda Street' } });
    expect(onChange).toHaveBeenCalledWith('12 Jacaranda Street');
  });
});

describe('Question', () => {
  it('labels the control it is given the id of', () => {
    render(
      <Question label="How much, in rand?" htmlFor="amount">
        <input id="amount" />
      </Question>,
    );
    expect(screen.getByLabelText('How much, in rand?').id).toBe('amount');
  });
});
