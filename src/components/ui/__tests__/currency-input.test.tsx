import { useLayoutEffect, useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import { CurrencyInputField } from '../currency-input';
import { NumberInputField } from '../number-input';

/** Types one character at a time at the end of the field, like a person. */
function typeInto(input: HTMLInputElement, text: string) {
  fireEvent.focus(input);
  for (const ch of text) {
    fireEvent.change(input, { target: { value: input.value + ch } });
  }
}

function NumberStateCurrency({ initial = 0 }: { initial?: number }) {
  const [value, setValue] = useState<number>(initial);
  return (
    <>
      <CurrencyInputField
        aria-label="Amount"
        value={value}
        onValueChange={(v) => setValue(v ?? 0)}
      />
      <output data-testid="stored">{value}</output>
    </>
  );
}

describe('CurrencyInputField', () => {
  it('types 265 into a zero amount as 265, not 0265', () => {
    render(<NumberStateCurrency />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    expect(input.value).toBe('');
    typeInto(input, '265');
    expect(input.value).toBe('265');
    expect(screen.getByTestId('stored').textContent).toBe('265');
  });

  it('adds a comma every three digits while typing and takes cents after "."', () => {
    render(<NumberStateCurrency />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    typeInto(input, '1234567.891');
    expect(input.value).toBe('1,234,567.89');
    expect(screen.getByTestId('stored').textContent).toBe('1234567.89');
  });

  it('shows the comma and the "." as they are typed, and changes nothing afterwards', () => {
    render(<NumberStateCurrency />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    typeInto(input, '1500');
    expect(input.value).toBe('1,500');
    typeInto(input, '.');
    expect(input.value).toBe('1,500.');
    typeInto(input, '5');
    expect(input.value).toBe('1,500.5');
    fireEvent.blur(input);
    expect(input.value).toBe('1,500.5');
  });

  it('drops a dangling "." when the field is left', () => {
    render(<NumberStateCurrency />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    typeInto(input, '20.');
    fireEvent.blur(input);
    expect(input.value).toBe('20');
  });

  it('shows rands with an R and a stored amount with separators', () => {
    render(<NumberStateCurrency initial={2500000} />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    expect(input.value).toBe('2,500,000');
    expect(screen.getByText('R')).toBeTruthy();
  });

  it('hands react-hook-form the raw number string', () => {
    const onChange = vi.fn();
    render(<CurrencyInputField aria-label="Amount" name="income" value="" onChange={onChange} />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '12345.6' } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        target: expect.objectContaining({ value: '12345.6', name: 'income' }),
      }),
    );
  });

  it('follows the value when it changes from outside', () => {
    const { rerender } = render(<CurrencyInputField aria-label="Amount" value={100} />);
    rerender(<CurrencyInputField aria-label="Amount" value={1500000} />);
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('1,500,000');
  });

  it('shows a value from outside in the same commit as the rest of the screen', () => {
    // Read the field the moment React commits, before any passive effect runs.
    // A prefill that put the figure on screen one render later showed its
    // "Filled from the client's profile" notice beside the old figure.
    const seen: string[] = [];
    function Filled({ value }: { value: number }) {
      const ref = useRef<HTMLInputElement>(null);
      useLayoutEffect(() => {
        seen.push(ref.current?.value ?? '');
      }, [value]);
      return <CurrencyInputField ref={ref} aria-label="Amount" value={value} />;
    }
    const { rerender } = render(<Filled value={100} />);
    rerender(<Filled value={1500000} />);
    expect(seen).toEqual(['100', '1,500,000']);
  });
});

function NumberState({ initial = 0 }: { initial?: number }) {
  const [value, setValue] = useState<number>(initial);
  return (
    <NumberInputField aria-label="Children" value={value} onValueChange={(v) => setValue(v ?? 0)} />
  );
}

describe('NumberInputField', () => {
  it('empties a 0 on focus, so typing 3 gives 3, not 03', () => {
    render(<NumberState />);
    const input = screen.getByLabelText('Children') as HTMLInputElement;
    expect(input.value).toBe('0');
    typeInto(input, '3');
    expect(input.value).toBe('3');
  });

  it('puts the 0 back when left empty, and takes digits only', () => {
    render(<NumberState />);
    const input = screen.getByLabelText('Children') as HTMLInputElement;
    fireEvent.focus(input);
    expect(input.value).toBe('');
    fireEvent.blur(input);
    expect(input.value).toBe('0');
    typeInto(input, '1a2');
    expect(input.value).toBe('12');
  });

  it('shows each digit as it is typed, with no separators', () => {
    render(<NumberState />);
    const input = screen.getByLabelText('Children') as HTMLInputElement;
    fireEvent.focus(input);
    const seen: string[] = [];
    for (const ch of '12345') {
      fireEvent.change(input, { target: { value: input.value + ch } });
      seen.push(input.value);
    }
    expect(seen).toEqual(['1', '12', '123', '1234', '12345']);
  });

  it('takes a leading "-" only when negatives are allowed', () => {
    const { rerender } = render(<NumberInputField aria-label="Offset" value={0} />);
    const input = screen.getByLabelText('Offset') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '-5' } });
    expect(input.value).toBe('5');
    rerender(<NumberInputField aria-label="Offset" value={0} allowNegative />);
    fireEvent.change(input, { target: { value: '-05' } });
    expect(input.value).toBe('-5');
  });

  it('allows decimals when asked, without separators', () => {
    render(<NumberInputField aria-label="Rate" value={6} decimals={2} />);
    const input = screen.getByLabelText('Rate') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '12345.678' } });
    expect(input.value).toBe('12345.67');
  });
});

// A phone set to South Africa may offer a comma and no point on its number pad.
describe('a comma typed for the decimals', () => {
  it('starts the decimals of a percentage instead of making it a hundred times bigger', () => {
    const onValueChange = vi.fn();
    render(
      <NumberInputField aria-label="Rate" value={0} decimals={2} onValueChange={onValueChange} />,
    );
    const input = screen.getByLabelText('Rate') as HTMLInputElement;
    typeInto(input, '10,75');
    expect(input.value).toBe('10.75');
    expect(onValueChange).toHaveBeenLastCalledWith(10.75);
  });

  it('starts the cents of an amount that has commas between its thousands', () => {
    render(<NumberStateCurrency />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    typeInto(input, '1234567,89');
    expect(input.value).toBe('1,234,567.89');
    expect(screen.getByTestId('stored').textContent).toBe('1234567.89');
  });

  it('puts the caret after the point it became, wherever it was typed', () => {
    render(<NumberStateCurrency initial={123450} />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    input.focus();
    // "123,4|50" with a comma typed at the caret.
    fireEvent.change(input, {
      target: { value: '123,4,50', selectionStart: 6, selectionEnd: 6 },
    });
    expect(input.value).toBe('1,234.50');
    expect(input.selectionStart).toBe(6);
  });

  it('is read in a pasted amount, and a comma between thousands is not', () => {
    render(<NumberStateCurrency initial={1500000} />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    const paste = (value: string) => {
      fireEvent.change(input, { target: { value } });
      return input.value;
    };
    expect(paste('R 1 234,50')).toBe('1,234.50');
    expect(paste('')).toBe('');
    expect(paste('1,234')).toBe('1,234');
    expect(paste('1,234.5')).toBe('1,234.5');
  });

  it.each([
    ['1,500,000', '1,500,000', '1500000'],
    ['12,345,678.9', '12,345,678.9', '12345678.9'],
    ['1,500,50', '1,500.50', '1500.5'],
    ['1,50', '1.50', '1.5'],
  ])('is a comma between thousands once three digits follow it: %s', (typed, shown, stored) => {
    render(<NumberStateCurrency />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    typeInto(input, typed);
    expect(input.value).toBe(shown);
    expect(screen.getByTestId('stored').textContent).toBe(stored);
  });

  it('keeps the cents of an amount the person comes back to', () => {
    render(<NumberStateCurrency />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    typeInto(input, '1234,50');
    fireEvent.blur(input);
    typeInto(input, '0');
    expect(input.value).toBe('1,234.50');
  });

  it('is never read into the commas between thousands when digits are deleted or replaced', () => {
    render(<NumberStateCurrency initial={1234} />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    const edit = (value: string, caret = value.length) => {
      fireEvent.change(input, { target: { value: '1,234' } });
      fireEvent.change(input, {
        target: { value, selectionStart: caret, selectionEnd: caret },
      });
      return input.value;
    };
    expect(edit('1,23')).toBe('123');
    expect(edit('1,')).toBe('1');
    expect(edit(',234', 0)).toBe('234');
    expect(edit('1,25')).toBe('125');
  });
});
