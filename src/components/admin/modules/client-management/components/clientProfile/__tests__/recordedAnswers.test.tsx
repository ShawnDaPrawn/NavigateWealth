/**
 * The application form, the "new client" form and the client import store the
 * words people read, the profile a code of its own. The staff editor once
 * showed an empty box for the first, and hid the questions that depend on them.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddressSection } from '@/components/admin/profile-sections/AddressSection';
import { EmploymentSection } from '@/components/admin/profile-sections/EmploymentSection';
import { FamilySection } from '@/components/admin/profile-sections/FamilySection';
import { ClientProfileContactCard } from '../ClientProfileContactCard';
import type { ClientProfileHook } from '../clientProfileHook';
import { ClientProfilePersonalCard } from '../ClientProfilePersonalCard';

const box = (name: string) => screen.getByRole('combobox', { name }).textContent;

function cards(profileData: Record<string, unknown>) {
  const handleInputChange = vi.fn();
  const state = { profileData } as unknown as ClientProfileHook['state'];
  const actions = { handleInputChange } as unknown as ClientProfileHook['actions'];
  render(
    <>
      <ClientProfilePersonalCard state={state} actions={actions} />
      <ClientProfileContactCard profile={state.profileData} actions={actions} />
    </>,
  );
  return handleInputChange;
}

describe('the staff editor shows what is recorded', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('for gender, marriage and the contact method, as the application stores them', () => {
    cards({
      gender: 'Male',
      maritalStatus: 'Married',
      maritalRegime: 'Out of Community of Property (without accrual)',
      preferredContactMethod: 'Phone Call',
    });
    expect(box('Gender')).toBe('Male');
    expect(box('Marital Status')).toBe('Married');
    expect(box('Marital Regime')).toBe('Out of Community of Property (without accrual)');
    expect(box('Preferred Contact Method')).toBe('Phone');
  });

  it('for a regime a client chose in the portal, and stores the code of a new choice', () => {
    const change = cards({ maritalStatus: 'married', maritalRegime: 'antenuptial-with-accrual' });
    expect(box('Marital Regime')).toBe('Out of Community of Property (with accrual)');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Marital Regime' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: 'In Community of Property' }));
    expect(change).toHaveBeenCalledWith('maritalRegime', 'in_community');
  });

  it('asks for a regime only of somebody who is married', () => {
    cards({ maritalStatus: 'Life Partner' });
    expect(box('Marital Status')).toBe('Life Partner');
    expect(screen.queryByRole('combobox', { name: 'Marital Regime' })).toBeNull();
  });

  it('copies the words of an answer, not its code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    cards({ maritalStatus: 'married', maritalRegime: 'in_community' });
    const regime = screen.getByRole('combobox', { name: 'Marital Regime' }).parentElement!;
    fireEvent.click(regime.querySelector('button:not([role="combobox"])')!);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('In Community of Property'));
  });

  it('for the provinces of both addresses', () => {
    render(
      <AddressSection
        profileData={{ residentialProvince: 'KwaZulu-Natal', workProvince: 'western_cape' }}
        handleInputChange={vi.fn()}
        proofOfResidenceInEditMode={false}
        proofOfResidenceToDelete={false}
        editProofOfResidence={vi.fn()}
        confirmDeleteProofOfResidence={vi.fn()}
        handleProofOfResidenceUpload={vi.fn()}
        saveProofOfResidence={vi.fn()}
        removeProofOfResidence={vi.fn()}
        setProofOfResidenceToDelete={vi.fn()}
      />,
    );
    const shown = screen.getAllByRole('combobox').map((select) => select.textContent);
    expect(shown).toContain('KwaZulu-Natal');
    expect(shown).toContain('Western Cape');
  });

  it('for a contract worker, employers included', () => {
    render(
      <EmploymentSection
        profileData={{
          employmentStatus: 'contract',
          employers: [{ id: 'e', jobTitle: 'Surveyor', employerName: 'Acme', industry: 'Mining' }],
        }}
        employersInEditMode={new Set()}
        selfEmployedInEditMode={false}
        employerToDelete={null}
        handleInputChange={vi.fn()}
        addEmployer={vi.fn()}
        editEmployer={vi.fn()}
        saveEmployer={vi.fn()}
        cancelEditEmployer={vi.fn()}
        confirmDeleteEmployer={vi.fn()}
        removeEmployer={vi.fn()}
        updateEmployer={vi.fn()}
        setPrimaryEmployer={vi.fn()}
        editSelfEmployed={vi.fn()}
        saveSelfEmployed={vi.fn()}
        cancelEditSelfEmployed={vi.fn()}
        setEmployerToDelete={vi.fn()}
      />,
    );
    expect(box('Employment Status')).toBe('Contract Worker');
    expect(screen.getAllByText('Surveyor').length).toBeGreaterThan(0);
  });

  it('for a spouse recorded when the application was approved', () => {
    render(
      <FamilySection
        profileData={{
          familyMembers: [{ id: 's', fullName: 'Sipho', relationship: 'Spouse', gender: 'Male' }],
        }}
        familyMembersInEditMode={new Set(['s'])}
        familyMemberToDelete={null}
        addFamilyMember={vi.fn()}
        editFamilyMember={vi.fn()}
        saveFamilyMember={vi.fn()}
        cancelEditFamilyMember={vi.fn()}
        confirmDeleteFamilyMember={vi.fn()}
        removeFamilyMember={vi.fn()}
        updateFamilyMember={vi.fn()}
        setFamilyMemberToDelete={vi.fn()}
      />,
    );
    expect(box('Relationship *')).toBe('Spouse');
    expect(box('Gender')).toBe('Male');
  });
});
