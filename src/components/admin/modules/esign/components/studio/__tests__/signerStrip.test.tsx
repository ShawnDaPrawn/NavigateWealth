/**
 * The strip of signers above the page. Pressing a name showed that person's
 * fields only, and the next signature still went to whoever was chosen before:
 * a document could go out with every field on the first signer.
 */
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import type { SignerFormData } from '../../../types';
import { useFieldSelection } from '../../useFieldSelection';
import { SignerLegend } from '../SignerLegend';
import { SignerPicker } from '../SignerPicker';

const signer = (key: string, name: string, order: number): SignerFormData => ({
  recipientKey: key,
  name,
  email: `${key}@example.invalid`,
  role: 'Signer',
  order,
  otpRequired: true,
});
const signers = [signer('ann', 'Ann', 1), signer('lee', 'Lee', 2), signer('sam', 'Sam', 3)];

function Studio() {
  const [chosen, setChosen] = useState<string | undefined>('ann');
  const { visibleSignerIds, toggleSignerFilter, clearSignerFilter } = useFieldSelection(chosen);
  return (
    <>
      <SignerLegend
        signers={signers}
        selectedSignerId={chosen}
        setSelectedSignerId={setChosen}
        fieldCountsBySigner={{ ann: 2 }}
        visibleSignerIds={visibleSignerIds}
        toggleSignerFilter={toggleSignerFilter}
        clearSignerFilter={clearSignerFilter}
      />
      <SignerPicker signers={signers} selectedSignerId={chosen} onSelect={setChosen} />
      <output>
        {chosen} | {visibleSignerIds ? [...visibleSignerIds].join(' ') : 'everybody'}
      </output>
    </>
  );
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
/** "whose fields are placed next | whose fields are shown" */
const state = () => screen.getByRole('status').textContent;

describe('pressing a signer’s name', () => {
  it('shows their fields, and the next field is for them', () => {
    render(<Studio />);
    expect(state()).toBe('ann | everybody');

    press('Lee');
    expect(state()).toBe('lee | lee');
    expect(screen.getByRole('button', { name: 'Placing Fields For Lee' })).toBeTruthy();

    press('Sam');
    expect(state()).toBe('sam | lee sam');
  });

  it('a second time puts them away, and the next field is for somebody still shown', () => {
    render(<Studio />);
    press('Lee');
    press('Sam');

    press('Sam');
    expect(state()).toBe('lee | lee');
    press('Lee');
    expect(state()).toBe('lee | everybody');
  });

  it('leaves the choice alone when somebody else is put away', () => {
    render(<Studio />);
    press('Lee');
    press('Sam');
    press('Lee');
    expect(state()).toBe('sam | sam');
  });
});

it('shows the fields of whoever is chosen another way while only some are shown', () => {
  render(<Studio />);
  press('Lee');
  press('2 fields: place more for Ann');
  expect(state()).toBe('ann | lee ann');

  press('Clear filter');
  expect(state()).toBe('ann | everybody');
});

it('does nothing for somebody who only receives a copy', () => {
  const choose = vi.fn();
  const filter = vi.fn();
  render(
    <SignerLegend
      signers={[{ ...signers[0], kind: 'cc' }]}
      selectedSignerId={undefined}
      setSelectedSignerId={choose}
      fieldCountsBySigner={{}}
      visibleSignerIds={null}
      toggleSignerFilter={filter}
      clearSignerFilter={vi.fn()}
    />,
  );
  press(/^Ann/);
  expect(choose).not.toHaveBeenCalled();
  expect(filter).not.toHaveBeenCalled();
});
