/**
 * A template's recipients have a role and no name yet. The studio showed them
 * as empty labels, so nobody could tell the client's fields from the
 * adviser's.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import type { SignerFormData } from '../../../types';
import { recipientLabel } from '../../../recipientIdentity';
import { AssigneeSelect } from '../AssigneeSelect';
import { SignerLegend } from '../SignerLegend';
import { SignerPicker } from '../SignerPicker';

const slot = (key: string, role: string, order: number): SignerFormData => ({
  recipientKey: key,
  name: '',
  email: '',
  role,
  order,
  otpRequired: false,
});
const signers = [slot('r1', 'Client', 1), slot('r2', 'Adviser', 2)];

describe('signers without a name', () => {
  it('are told apart by their role and number', () => {
    expect(signers.map((signer) => recipientLabel(signer))).toEqual(['Client 1', 'Adviser 2']);
    expect(recipientLabel({ ...signers[0], email: 'sam@example.invalid' })).toBe(
      'sam@example.invalid',
    );
    expect(recipientLabel({ ...signers[0], name: 'Sam Example' })).toBe('Sam Example');
    expect(recipientLabel(undefined)).toBe('No recipient');
  });

  it('can be picked for the next fields', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <SignerPicker signers={signers} selectedSignerId="r1" onSelect={onSelect} />,
    );
    const picker = screen.getByRole('button', { name: 'Placing Fields For Client 1' });
    fireEvent.keyDown(picker, { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: /Adviser 2/ }));
    expect(onSelect).toHaveBeenCalledWith('r2');

    rerender(<SignerPicker signers={signers} selectedSignerId={undefined} onSelect={onSelect} />);
    expect(screen.getByText('Select signer')).toBeTruthy();
  });

  it('are named in the strip above the page, and in a field’s properties', () => {
    const onAssign = vi.fn();
    render(
      <>
        <SignerLegend
          signers={signers}
          selectedSignerId="r1"
          setSelectedSignerId={vi.fn()}
          fieldCountsBySigner={{ r1: 2 }}
          visibleSignerIds={null}
          toggleSignerFilter={vi.fn()}
          clearSignerFilter={vi.fn()}
        />
        <AssigneeSelect signers={signers} signerId="r1" onAssign={onAssign} />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Client 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Adviser 2' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Assigned To'), { target: { value: 'r2' } });
    expect(onAssign).toHaveBeenCalledWith('r2');
  });
});
