import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EsignField, SignerFormData } from '../../types';
import { FieldPropertiesPanel } from '../FieldPropertiesPanel';

const signers: SignerFormData[] = [
  {
    recipientKey: 'r1',
    name: 'Kim',
    email: 'family@example.com',
    otpRequired: true,
    clientId: 'client-1',
  },
  {
    recipientKey: 'r2',
    name: 'Jo',
    email: 'family@example.com',
    otpRequired: true,
    role: 'Spouse',
  },
  {
    recipientKey: 'cc',
    name: 'Archive',
    email: 'office@example.com',
    otpRequired: false,
    kind: 'cc',
  },
];
const base: EsignField = {
  id: 'total',
  envelope_id: 'envelope',
  type: 'text',
  page: 0,
  x: 10,
  y: 20,
  width: 72,
  height: 36,
  required: false,
  metadata: { label: 'Total' },
  signer_id: 'r1',
  created_at: '2026-06-12',
  updated_at: '2026-06-12',
};
const sources: EsignField[] = [
  { ...base, id: 'amount', metadata: { label: 'Monthly amount' } },
  { ...base, id: 'agreed', type: 'checkbox', metadata: { helpText: 'Client agrees' } },
  { ...base, id: 'start', type: 'date', page: 1, metadata: {} },
];

// Keep edits controlled as they are in the studio. Each edit should keep the
// metadata from previous steps, including keys it does not own.
function edit(
  initial: Partial<EsignField> = {},
  otherFields: EsignField[] = [],
  pageSize?: { width: number; height: number },
  people = signers,
) {
  const update = vi.fn<(id: string, patch: Partial<EsignField>) => void>();
  const remove = vi.fn();
  function Editor() {
    const [field, setField] = useState({ ...base, ...initial });
    return (
      <FieldPropertiesPanel
        field={field}
        signers={people}
        allFields={[field, ...otherFields]}
        onUpdate={(id, patch) => {
          update(id, patch);
          setField((prev) => ({ ...prev, ...patch }));
        }}
        onDelete={remove}
        pageSize={pageSize}
      />
    );
  }
  render(<Editor />);
  return { update, remove, metadata: () => update.mock.lastCall?.[1].metadata };
}

// Radix scrolls the selected option into view on opening.
const scrollIntoView = Element.prototype.scrollIntoView;
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterAll(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
});

async function choose(current: string, next: RegExp) {
  const trigger = screen.getByText(current).closest('button')!;
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: next }), { key: 'Enter' });
}

function change(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function numberBox(label: string) {
  return within(screen.getByText(label).parentElement!).getByRole<HTMLInputElement>('textbox');
}

describe('signer and field selection', () => {
  it('shows guidance until a field is selected and never assigns an orphan to the first signer', () => {
    const props = { signers, onUpdate: vi.fn(), onDelete: vi.fn() };
    const { rerender } = render(<FieldPropertiesPanel {...props} field={null} />);
    screen.getByText('No Field Selected');
    expect(screen.queryByRole('button')).toBeNull();
    rerender(
      <FieldPropertiesPanel
        {...props}
        field={{ ...base, type: 'signature', signer_id: 'removed' }}
      />,
    );
    expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe('');
    expect(screen.getByRole<HTMLOptionElement>('option', { name: /Nobody/ }).disabled).toBe(true);
    expect(screen.queryByRole('option', { name: /Archive/ })).toBeNull();
    expect(props.onUpdate).not.toHaveBeenCalled();
    expect(screen.queryByText('Validation')).toBeNull();
    screen.getByText(/Add another field/);
  });

  it('distinguishes recipients sharing an email and edits only the selected field', () => {
    const { update, remove } = edit({ type: 'signature' });
    const assigned = screen.getByRole<HTMLSelectElement>('combobox');
    expect(assigned.value).toBe('r1');
    change(assigned, 'r2');
    expect(assigned.selectedOptions[0].textContent).toBe('Jo (Spouse)');
    expect(update).toHaveBeenCalledExactlyOnceWith('total', { signer_id: 'r2' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Required Field' }));
    expect(update).toHaveBeenLastCalledWith('total', { required: true });
    fireEvent.click(screen.getByRole('button', { name: 'Delete field' }));
    expect(remove).toHaveBeenCalledExactlyOnceWith('total');
  });

  it.each(['dropdown', 'radio'] as const)(
    'trims %s options on blur and warns until two are usable',
    (type) => {
      const { metadata } = edit({ type });
      const options = screen.getByRole('textbox', { name: 'One option per line' });
      change(options, ' Annual \n \n');
      screen.getByText(/Add at least two options/);
      change(options, ' Annual \n \n Monthly ');
      expect(metadata()?.options).toEqual([' Annual ', ' ', ' Monthly ']);
      expect(screen.queryByText(/Add at least two options/)).toBeNull();
      fireEvent.blur(options);
      expect(metadata()).toEqual({ label: 'Total', options: ['Annual', 'Monthly'] });
    },
  );

  it('persists note instructions as read-only text for the signer', () => {
    const { update } = edit({ type: 'note' });
    change(screen.getByPlaceholderText(/Instructions or information/), 'Use your full legal name.');
    expect(update).toHaveBeenCalledWith('total', { value: 'Use your full legal name.' });
    screen.getByText(/read-only text and printed/);
  });
});

describe('text field rules', () => {
  it('warns on invalid patterns and removes cleared constraints without dropping unrelated metadata', async () => {
    const { metadata } = edit();
    await choose('Free text', /Custom pattern/);
    const pattern = screen.getByPlaceholderText(/A-Z/);
    change(pattern, '[');
    screen.getByText('Invalid regular expression');
    change(pattern, '^[A-Z]{3}$');
    expect(screen.queryByText('Invalid regular expression')).toBeNull();
    change(numberBox('Min length'), '2');
    change(numberBox('Max length'), '3');
    const help = screen.getByPlaceholderText(/Enter your full SA ID/);
    change(help, 'Enter initials');
    expect(metadata()).toEqual({
      label: 'Total',
      format: 'custom_regex',
      pattern: '^[A-Z]{3}$',
      minLength: 2,
      maxLength: 3,
      helpText: 'Enter initials',
    });
    change(help, '');
    change(numberBox('Min length'), '');
    expect(metadata()).toEqual({
      label: 'Total',
      format: 'custom_regex',
      pattern: '^[A-Z]{3}$',
      maxLength: 3,
    });
  });

  it('separates the CRM data source from the signer and restores manual entry when unbound', async () => {
    const { update, metadata } = edit();
    const input = screen.getByPlaceholderText<HTMLInputElement>('Pre-fill text...');
    change(input, 'Temporary');
    expect(update).toHaveBeenCalledWith('total', { value: 'Temporary' });
    await choose('No pre-fill', /^Client name/);
    expect(input.disabled).toBe(true);
    screen.getByText(/from Kim's client record/);
    await choose('Kim (completes this field)', /^Jo$/);
    screen.getByText(/Jo isn't linked/);
    fireEvent.click(screen.getByRole('checkbox', { name: /Lock value/ }));
    expect(metadata()).toEqual({
      label: 'Total',
      prefill: { token: 'client.name', locked: true, source: 'r2' },
    });
    await choose('Jo', /Kim \(completes this field\)/);
    expect(metadata()?.prefill).toEqual({ token: 'client.name', locked: true });
    await choose('Client name', /^Request ID/);
    expect(metadata()?.prefill).toEqual({ token: 'envelope.request_id', locked: true });
    screen.getByText('Filled when you send, from the envelope.');
    expect(screen.queryByLabelText('Whose details fill this field')).toBeNull();
    await choose('Request ID', /^No pre-fill$/);
    expect(metadata()).toEqual({ label: 'Total' });
    expect(input.disabled).toBe(false);
  });

  it('does not say of a place in a template that nobody’s record is linked', () => {
    // The client is chosen when the template is used.
    const place = { recipientKey: 'r1', name: '', email: '', role: 'Spouse', otpRequired: true };
    const metadata = { label: 'Total', prefill: { token: 'client.name' as const } };
    edit({ metadata }, [], undefined, [place]);
    screen.getByText(/from the recipient's client record/);
    expect(screen.queryByText(/isn't linked/)).toBeNull();
  });

  it('appends tokens from other fields and bounds the precision of a calculated value', async () => {
    const { metadata } = edit({}, sources);
    const formula = screen.getByPlaceholderText(/field:abc/);
    const precision = numberBox('Precision');
    expect(precision.disabled).toBe(true);
    await choose('Choose a field…', /^Monthly amount$/);
    expect(metadata()?.calculated).toMatchObject({ formula: '{field:amount}', precision: 2 });
    change(formula, '{field:amount} * 12');
    change(screen.getByPlaceholderText(/^R\s*$/), 'R ');
    change(precision, '9');
    expect(metadata()?.calculated).toEqual({
      formula: '{field:amount} * 12',
      precision: 6,
      prefix: 'R ',
    });
    screen.getByText('Read-only on signer side');
    change(formula, ' ');
    expect(metadata()).toEqual({ label: 'Total' });
    expect(precision.disabled).toBe(true);
    expect(screen.queryByText('Read-only on signer side')).toBeNull();
  });

  it('combines conditional rules without referencing itself and removes the condition with the last rule', async () => {
    const { metadata } = edit({ type: 'date' }, sources);
    fireEvent.click(screen.getByRole('button', { name: /Show this field only when/ }));
    change(screen.getByPlaceholderText('value'), '100');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Clear when hidden' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add another rule' }));
    const secondSource = screen.getAllByText('Monthly amount')[1].closest('button')!;
    fireEvent.keyDown(secondSource, { key: 'ArrowDown' });
    const list = within(await screen.findByRole('listbox'));
    expect(list.queryByRole('option', { name: 'Total' })).toBeNull();
    list.getByRole('option', { name: 'Date #3 (page 1)' });
    fireEvent.keyDown(list.getByRole('option', { name: 'Client agrees' }), { key: 'Enter' });
    const secondOperator = screen.getAllByText('is exactly')[1].closest('button')!;
    fireEvent.keyDown(secondOperator, { key: 'ArrowDown' });
    fireEvent.keyDown(await screen.findByRole('option', { name: 'is checked' }), { key: 'Enter' });
    expect(screen.getAllByPlaceholderText('value')).toHaveLength(1);
    expect(metadata()?.conditional).toMatchObject({
      clearOnHide: true,
      rules: [
        { sourceFieldId: 'amount', operator: 'equals', value: '100' },
        { sourceFieldId: 'agreed', operator: 'is_checked' },
      ],
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove rule' })[0]);
    expect(metadata()?.conditional).toMatchObject({
      clearOnHide: true,
      rules: [{ sourceFieldId: 'agreed' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove rule' }));
    expect(metadata()).toEqual({ label: 'Total' });
  });
});

describe('field placement', () => {
  it('converts millimetres back to percentages for position and points for size', () => {
    // At 72 points per inch this page measures 254 x 508 mm.
    const { update } = edit({ type: 'signature' }, [], { width: 720, height: 1440 });
    screen.getByText('Width (mm)');
    change(screen.getByLabelText(/from the left edge/), '127');
    expect(update).toHaveBeenLastCalledWith('total', { x: expect.closeTo(50) });
    change(screen.getByLabelText(/from the top edge/), '127');
    expect(update).toHaveBeenLastCalledWith('total', { y: expect.closeTo(25) });
    change(screen.getByLabelText('Field width'), '50');
    expect(update).toHaveBeenLastCalledWith('total', { width: expect.closeTo(141.73) });
    change(screen.getByLabelText('Field height'), '10');
    expect(update).toHaveBeenLastCalledWith('total', { height: expect.closeTo(28.35) });
  });

  it('uses percentages and points without page dimensions and ignores blank size changes', () => {
    const { update } = edit({ type: 'signature' });
    screen.getByText('X (%)');
    screen.getByText('Height (pt)');
    const height = screen.getByLabelText('Field height');
    change(height, '');
    expect(update).not.toHaveBeenCalled();
    change(height, '1');
    expect(update).toHaveBeenLastCalledWith('total', { height: 6 });
    change(screen.getByLabelText('Field width'), '90');
    expect(update).toHaveBeenLastCalledWith('total', { width: 90 });
    change(screen.getByLabelText(/from the left edge/), '16');
    expect(update).toHaveBeenLastCalledWith('total', { x: 16 });
    change(screen.getByLabelText(/from the top edge/), '32');
    expect(update).toHaveBeenLastCalledWith('total', { y: 32 });
  });
});
