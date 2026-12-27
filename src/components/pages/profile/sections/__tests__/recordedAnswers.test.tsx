/**
 * The application form, the "new client" form and the client import store the
 * words people read, the profile a code of its own. The portal once showed an
 * empty box for the first, and hid the questions that depend on them.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AddressSection } from '../AddressSection';
import { ContactDetailsSection } from '../ContactDetailsSection';
import { EmploymentSection } from '../EmploymentSection';
import { FamilySection } from '../FamilySection';
import { PersonalInfoSection } from '../PersonalInfoSection';
import { getInitialProfileData } from '../../profileDefaults';
import type { ProfileData } from '../../types';

const record = (answers: Record<string, unknown>) =>
  ({ ...getInitialProfileData(), ...answers }) as ProfileData;

const box = (name: string) => screen.getByRole('combobox', { name }).textContent;

const personal = (answers: Record<string, unknown>) =>
  render(
    <PersonalInfoSection
      profileData={record(answers)}
      handleInputChange={vi.fn()}
      incomeValidationError=""
      setIncomeValidationError={vi.fn()}
      setProfileData={vi.fn()}
      setSaveSuccess={vi.fn()}
    />,
  );

const employment = (answers: Record<string, unknown>) =>
  render(
    <EmploymentSection
      profileData={record(answers)}
      handleInputChange={vi.fn()}
      employersInEditMode={new Set()}
      employerToDelete={null}
      setEmployerToDelete={vi.fn()}
      addEmployer={vi.fn()}
      updateEmployer={vi.fn()}
      setPrimaryEmployer={vi.fn()}
      saveEmployer={vi.fn()}
      editEmployer={vi.fn()}
      cancelEditEmployer={vi.fn()}
      confirmDeleteEmployer={vi.fn()}
      removeEmployer={vi.fn()}
      selfEmployedInEditMode={false}
      editSelfEmployed={vi.fn()}
      saveSelfEmployed={vi.fn()}
      cancelEditSelfEmployed={vi.fn()}
    />,
  );

describe('the client’s profile shows what is recorded', () => {
  it('for gender and marriage, as the application stores them', () => {
    personal({
      title: 'Mrs',
      gender: 'Female',
      maritalStatus: 'Married',
      maritalRegime: 'Out of Community of Property (with accrual)',
    });
    expect(box('Title')).toBe('Mrs');
    expect(box('Gender')).toBe('Female');
    expect(box('Status')).toBe('Married');
    expect(box('Marital Regime')).toBe('Out of Community of Property (with accrual)');
  });

  it('for a marital regime stored with the portal’s own codes until 2026-12', () => {
    personal({ maritalStatus: 'married', maritalRegime: 'community-of-property' });
    expect(box('Marital Regime')).toBe('In Community of Property');
  });

  it('for the province and the contact method', () => {
    render(
      <>
        <ContactDetailsSection
          profileData={record({ preferredContactMethod: 'Phone Call' })}
          handleInputChange={vi.fn()}
        />
        <AddressSection
          profileData={record({ residentialProvince: 'KwaZulu-Natal' })}
          handleInputChange={vi.fn()}
          proofOfResidenceInEditMode={false}
          proofOfResidenceToDelete={false}
          setProofOfResidenceToDelete={vi.fn()}
          handleProofOfResidenceUpload={vi.fn()}
          editProofOfResidence={vi.fn()}
          saveProofOfResidence={vi.fn()}
          confirmDeleteProofOfResidence={vi.fn()}
          removeProofOfResidence={vi.fn()}
        />
      </>,
    );
    const shown = screen.getAllByRole('combobox').map((select) => select.textContent);
    expect(shown).toContain('Phone');
    expect(shown).toContain('KwaZulu-Natal');
  });

  it('for a contract worker, employers included', () => {
    employment({
      employmentStatus: 'contract',
      employers: [{ id: 'e1', jobTitle: 'Surveyor', employerName: 'Acme', industry: 'Mining' }],
    });
    expect(box('Employment Status')).toBe('Contract Worker');
    expect(screen.getByText('Surveyor')).toBeTruthy();
  });

  it('for a spouse recorded when the application was approved', () => {
    render(
      <FamilySection
        profileData={record({
          familyMembers: [{ id: 's', fullName: 'Sipho', relationship: 'Spouse', gender: 'Male' }],
        })}
        familyMembersInEditMode={new Set(['s'])}
        familyMemberToDelete={null}
        setFamilyMemberToDelete={vi.fn()}
        addFamilyMember={vi.fn()}
        updateFamilyMember={vi.fn()}
        saveFamilyMember={vi.fn()}
        editFamilyMember={vi.fn()}
        cancelEditFamilyMember={vi.fn()}
        confirmDeleteFamilyMember={vi.fn()}
        removeFamilyMember={vi.fn()}
      />,
    );
    expect(box('Relationship *')).toBe('Spouse');
    expect(box('Gender')).toBe('Male');
  });
});
