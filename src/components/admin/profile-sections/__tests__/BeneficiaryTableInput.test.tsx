/**
 * The policy form's beneficiaries input, and how its rows are saved.
 */
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen } from '@/test/utils';
import { BeneficiaryTableInput } from '../BeneficiaryTableInput';
import { cleanBeneficiaryValues, hasPolicyValue } from '../policyFormModel';
import type { BeneficiaryRow } from '@/shared/beneficiaries';

function Harness({
  initial,
  onSave,
  idNumber,
}: {
  initial: unknown;
  onSave?: (value: unknown) => void;
  idNumber?: boolean;
}) {
  const [value, setValue] = useState<unknown>(initial);
  return (
    <>
      <BeneficiaryTableInput
        id="benes"
        label="Beneficiaries"
        value={value}
        onChange={(rows: BeneficiaryRow[]) => setValue(rows)}
        idNumber={idNumber}
      />
      <button type="button" onClick={() => onSave?.(value)}>
        save
      </button>
    </>
  );
}

describe('BeneficiaryTableInput', () => {
  it('adds beneficiaries as rows of name, relationship and share, and adds up the shares', () => {
    const onSave = vi.fn();
    render(<Harness initial={undefined} onSave={onSave} />);

    fireEvent.click(screen.getByRole('button', { name: 'Add beneficiary' }));
    fireEvent.change(screen.getByLabelText('Beneficiary 1 name'), {
      target: { value: 'Thandi Mokoena' },
    });
    fireEvent.change(screen.getByLabelText('Beneficiary 1 relationship'), {
      target: { value: 'Spouse' },
    });
    fireEvent.change(screen.getByLabelText('Beneficiary 1 share'), { target: { value: '60' } });
    expect(screen.getByText('Shares total 60%, not 100%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add beneficiary' }));
    fireEvent.change(screen.getByLabelText('Beneficiary 2 name'), {
      target: { value: 'Sipho Mokoena' },
    });
    fireEvent.change(screen.getByLabelText('Beneficiary 2 share'), { target: { value: '40' } });
    expect(screen.getByText('Shares total 100%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(onSave).toHaveBeenCalledWith([
      { name: 'Thandi Mokoena', relationship: 'Spouse', share: 60 },
      { name: 'Sipho Mokoena', relationship: '', share: 40 },
    ]);
  });

  it('removes a row', () => {
    render(
      <Harness
        initial={[
          { name: 'A', relationship: '', share: 50 },
          { name: 'B', relationship: '', share: 50 },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove beneficiary 1' }));
    expect((screen.getByLabelText('Beneficiary 1 name') as HTMLInputElement).value).toBe('B');
    expect(screen.queryByLabelText('Beneficiary 2 name')).toBeNull();
  });

  it('shows beneficiaries written as text until rows replace them', () => {
    render(<Harness initial="The children equally" />);
    expect(screen.getByText('Written as text')).toBeTruthy();
    expect(screen.getByText('The children equally')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add beneficiary' }));
    expect(screen.queryByText('Written as text')).toBeNull();
  });

  it('opens text written as "Name, relationship, share" as rows', () => {
    render(<Harness initial="Thandi Mokoena, Spouse, 100%" />);
    expect((screen.getByLabelText('Beneficiary 1 name') as HTMLInputElement).value).toBe(
      'Thandi Mokoena',
    );
    expect((screen.getByLabelText('Beneficiary 1 share') as HTMLInputElement).value).toBe('100');
  });
});

describe('saving beneficiaries', () => {
  const structure = [
    { id: 'benes', type: 'beneficiary_table' },
    { id: 'notes', type: 'long_text' },
  ];

  it('drops blank rows, and keeps text an older entry holds', () => {
    expect(
      cleanBeneficiaryValues(
        {
          benes: [
            { name: 'Thandi', relationship: 'Spouse', share: 100 },
            { name: '', relationship: '', share: null },
          ],
          notes: 'x',
        },
        structure,
      ),
    ).toEqual({ benes: [{ name: 'Thandi', relationship: 'Spouse', share: 100 }], notes: 'x' });
    expect(cleanBeneficiaryValues({ benes: 'As per will' }, structure)).toEqual({
      benes: 'As per will',
    });
    expect(
      cleanBeneficiaryValues({ benes: [{ name: '', relationship: '', share: null }] }, structure),
    ).toEqual({
      benes: '',
    });
    expect(cleanBeneficiaryValues({ notes: 'x' }, structure)).toEqual({ notes: 'x' });
  });

  it('counts a required beneficiaries field as filled only when a row has something in it', () => {
    expect(hasPolicyValue([])).toBe(false);
    expect(hasPolicyValue([{ name: '', relationship: '', share: null }])).toBe(false);
    expect(hasPolicyValue([{ name: 'Thandi', relationship: '', share: null }])).toBe(true);
  });

  it('captures an ID number when the structure asks for one', () => {
    const onSave = vi.fn();
    render(<Harness initial={undefined} onSave={onSave} idNumber />);
    fireEvent.click(screen.getByRole('button', { name: 'Add beneficiary' }));
    expect(screen.getByText('ID number')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Beneficiary 1 name'), { target: { value: 'Thandi' } });
    fireEvent.change(screen.getByLabelText('Beneficiary 1 ID number'), {
      target: { value: '8203150123087' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(onSave).toHaveBeenLastCalledWith([
      { name: 'Thandi', relationship: '', share: null, idNumber: '8203150123087' },
    ]);
  });

  it('asks for no ID number unless the structure does, or a row has one', () => {
    const { unmount } = render(
      <Harness initial={[{ name: 'Thandi', relationship: 'Spouse', share: 100 }]} />,
    );
    expect(screen.queryByLabelText('Beneficiary 1 ID number')).toBeNull();
    unmount();
    render(
      <Harness
        initial={[
          { name: 'Thandi', relationship: 'Spouse', share: 100, idNumber: '8203150123087' },
        ]}
      />,
    );
    expect((screen.getByLabelText('Beneficiary 1 ID number') as HTMLInputElement).value).toBe(
      '8203150123087',
    );
  });
});
