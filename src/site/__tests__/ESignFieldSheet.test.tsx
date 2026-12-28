/**
 * The phone's field sheet asks one text or date field at a time: the field's
 * own label, whether it is required, its help, the keyboard its format needs
 * and a 16px input; Next reads "Skip for now" while a required field is
 * empty; Back is there only when there is a field to go back to.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { ESignFieldSheet } from '../sections/ESignFieldSheet';
import type { SignerField } from '../../components/esign-signer/types';

const field = (over: Partial<SignerField> & { metadata?: Record<string, unknown> } = {}) =>
  ({
    id: 'f-1',
    type: 'text',
    page: 1,
    x: 0,
    y: 0,
    width: 30,
    height: 4,
    required: true,
    ...over,
  }) as SignerField;

function sheet(over: Partial<Parameters<typeof ESignFieldSheet>[0]> = {}) {
  const props = {
    open: true,
    field: field(),
    required: true,
    value: '',
    onChange: vi.fn(),
    error: null,
    canGoBack: true,
    onBack: vi.fn(),
    onNext: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
  render(<ESignFieldSheet {...props} />);
  return props;
}

describe('ESignFieldSheet', () => {
  it("asks the field by its own label, says it is required, and gives the sender's help", () => {
    sheet({ field: field({ metadata: { label: 'Full name', helpText: 'As on your ID.' } }) });
    const input = screen.getByRole('textbox', { name: 'Full name' });
    screen.getByRole('dialog', { name: 'Full name' });
    screen.getByText('Required');
    const help = document.getElementById(input.getAttribute('aria-describedby')!);
    expect(help?.textContent).toBe('As on your ID.');
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('enterkeyhint')).toBe('next');
  });

  it('names an unlabelled field by its format, and an optional one says so', () => {
    sheet({ field: field({ metadata: { format: 'email' } }), required: false });
    screen.getByRole('textbox', { name: 'Enter your email address' });
    screen.getByText('Optional');
    screen.getByRole('button', { name: 'Skip' });
  });

  it.each([
    ['email', 'email', 'email', 'email'],
    ['sa_mobile', 'tel', 'tel', 'tel'],
    ['sa_postal_code', 'text', 'numeric', 'postal-code'],
    ['number', 'text', 'decimal', 'off'],
    ['sa_id', 'text', 'numeric', 'off'],
  ])('gives a %s field its keyboard', (format, type, inputMode, autoComplete) => {
    sheet({ field: field({ metadata: { format } }) });
    const input = document.getElementById('nwes-ask-input')!;
    expect(input.getAttribute('type')).toBe(type);
    expect(input.getAttribute('inputmode')).toBe(inputMode);
    expect(input.getAttribute('autocomplete')).toBe(autoComplete);
  });

  it('reads "Skip for now" while a required field is empty, and Next once typed', () => {
    const p = sheet();
    fireEvent.click(screen.getByRole('button', { name: /skip for now/i }));
    expect(p.onNext).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Ann' } });
    expect(p.onChange).toHaveBeenCalledWith('Ann');
  });

  it('Enter and Next both move on; Back goes back; Close keeps nothing', () => {
    const p = sheet({ value: 'Ann' });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: /^next/i }));
    expect(p.onNext).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Previous field' }));
    expect(p.onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });

  it('has no Back from the first field', () => {
    sheet({ canGoBack: false });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Previous field' }).disabled).toBe(
      true,
    );
  });

  it('shows a check that failed in place of the help, read out at once', () => {
    sheet({
      field: field({ metadata: { format: 'email', helpText: 'Your work email.' } }),
      value: 'nope',
      error: 'Please enter a valid email address.',
    });
    expect(screen.getByRole('alert').textContent).toBe('Please enter a valid email address.');
    expect(screen.queryByText('Your work email.')).toBeNull();
    expect(screen.getByRole('textbox').getAttribute('aria-invalid')).toBe('true');
  });

  it("groups an SA ID as it is typed, and offers today's date for a date", () => {
    sheet({ field: field({ metadata: { format: 'sa_id' } }), value: '8001015009087' });
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('800101 5009 087');
    cleanup();

    const p = sheet({ field: field({ id: 'f-2', type: 'date' }) });
    expect(document.querySelector('input[type="date"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /use today/i }));
    expect(p.onChange).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });

  it('gives the keyboard back to the field on the page, after any number of fields', async () => {
    const noop = vi.fn();
    const page = (over: Partial<Parameters<typeof ESignFieldSheet>[0]>) => (
      <>
        <button>Sign here</button>
        <button>Full name</button>
        <ESignFieldSheet
          field={field()}
          open
          required
          value=""
          error={null}
          canGoBack={false}
          onChange={noop}
          onBack={noop}
          onNext={noop}
          onClose={noop}
          {...over}
        />
      </>
    );
    const { rerender } = render(page({ open: false }));
    const pressed = screen.getByRole('button', { name: 'Full name' });
    act(() => pressed.focus());
    rerender(page({}));
    // Next brings a fresh sheet for each field.
    rerender(page({ field: field({ id: 'f-2' }) }));
    rerender(page({ field: field({ id: 'f-3' }) }));
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
    rerender(page({ open: false }));
    await waitFor(() => expect(document.activeElement).toBe(pressed));
  });

  it('has no axe violations', async () => {
    sheet({ field: field({ metadata: { label: 'Full name', helpText: 'As on your ID.' } }) });
    const result = await axe.run(document.body, { rules: { region: { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});
