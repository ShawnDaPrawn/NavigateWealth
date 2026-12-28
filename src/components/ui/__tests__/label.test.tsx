/**
 * Some 500 labels in the app stood above a field without being tied to it, so
 * a screen reader read the field out without a name.
 */
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Checkbox } from '../checkbox';
import { Input } from '../input';
import { Label } from '../label';
import { RadioGroup, RadioGroupItem } from '../radio-group';
import { Select, SelectTrigger, SelectValue } from '../select';
import { Switch } from '../switch';
import { Textarea } from '../textarea';

const Choice = () => (
  <Select>
    <SelectTrigger>
      <SelectValue placeholder="Choose" />
    </SelectTrigger>
  </Select>
);

describe('Label', () => {
  it('names the field it stands above', () => {
    render(
      <>
        <div>
          <Label>Surname *</Label>
          <Input />
        </div>
        <div>
          <Label>Province</Label>
          <Choice />
        </div>
        <div>
          <Label>Notes</Label>
          <p>Optional</p>
          <div>
            <Textarea />
          </div>
        </div>
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Surname *' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Province' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Notes' })).toBeTruthy();
  });

  it('names several fields that share a row, each by its own label', () => {
    render(
      <div>
        <Label>From</Label>
        <Input type="date" data-testid="from" />
        <Label>To</Label>
        <Input type="date" data-testid="to" />
      </div>,
    );
    expect(screen.getByLabelText('From')).toBe(screen.getByTestId('from'));
    expect(screen.getByLabelText('To')).toBe(screen.getByTestId('to'));
  });

  it('names a box with its words after it, and a switch beside its row', () => {
    render(
      <>
        <div>
          <Checkbox />
          <Label>I agree</Label>
          <Input data-testid="other" />
        </div>
        <div>
          <div>
            <Label>Email me</Label>
            <p>Once a week</p>
          </div>
          <Switch />
        </div>
      </>,
    );
    expect(screen.getByRole('checkbox', { name: 'I agree' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Email me' })).toBeTruthy();
    expect(screen.getByTestId('other').hasAttribute('aria-labelledby')).toBe(false);
  });

  it('names a group of answers, and leaves the answers their own words', () => {
    render(
      <div>
        <Label>Do you smoke?</Label>
        <RadioGroup>
          <RadioGroupItem value="yes" id="yes" />
          <Label htmlFor="yes">Yes</Label>
          <RadioGroupItem value="no" id="no" />
          <Label htmlFor="no">No</Label>
        </RadioGroup>
      </div>,
    );
    expect(screen.getByRole('radiogroup', { name: 'Do you smoke?' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'No' })).toBeTruthy();
  });

  it('leaves alone what has a name, what belongs to another label, and what is not clear', () => {
    render(
      <>
        <div>
          <Label>Amount</Label>
          <Input aria-label="Amount in rand" />
        </div>
        <div>
          <Label>Shown only</Label>
          <p>R 100</p>
        </div>
        <div>
          <Label>Telephone</Label>
          <Input data-testid="phone" />
        </div>
        <div>
          <Label>Two of them</Label>
          <div>
            <Input data-testid="one" />
            <Input data-testid="two" />
          </div>
        </div>
        <div>
          <Label>Logo</Label>
          <input type="file" className="hidden" data-testid="hidden" />
        </div>
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Amount in rand' })).toBeTruthy();
    expect(screen.getByLabelText('Telephone')).toBe(screen.getByTestId('phone'));
    expect(screen.queryByLabelText('Shown only')).toBeNull();
    for (const id of ['one', 'two', 'hidden']) {
      expect(screen.getByTestId(id).hasAttribute('aria-labelledby')).toBe(false);
    }
  });

  it('keeps to htmlFor, and to a field that it wraps', () => {
    render(
      <>
        <Label htmlFor="elsewhere">City</Label>
        <Input data-testid="near" />
        <Input id="elsewhere" />
        <Label>
          <input type="checkbox" /> Remember me
        </Label>
        <Input data-testid="after" />
      </>,
    );
    expect(screen.getByLabelText('City').id).toBe('elsewhere');
    expect(screen.getByRole('checkbox', { name: 'Remember me' })).toBeTruthy();
    expect(screen.getByTestId('near').hasAttribute('aria-labelledby')).toBe(false);
    expect(screen.getByTestId('after').hasAttribute('aria-labelledby')).toBe(false);
  });

  it('follows a field that is replaced, and takes its name along when it goes', () => {
    function Form() {
      const [step, setStep] = useState(0);
      return (
        <div>
          <button onClick={() => setStep(step + 1)}>Next</button>
          {step < 2 && <Label>Country</Label>}
          {step === 0 ? <Input data-testid="text" /> : <Textarea data-testid="area" />}
        </div>
      );
    }
    render(<Form />);
    expect(screen.getByLabelText('Country')).toBe(screen.getByTestId('text'));
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByLabelText('Country')).toBe(screen.getByTestId('area'));
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByTestId('area').hasAttribute('aria-labelledby')).toBe(false);
  });
});
