import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FamilySection } from '../FamilySection';
import type { FamilyMember, ProfileData } from '../../types';

const member = (over: Partial<FamilyMember>): FamilyMember => ({
  id: 'm',
  fullName: '',
  relationship: '',
  dateOfBirth: '',
  gender: '',
  idPassportNumber: '',
  isFinanciallyDependent: false,
  isIncludedInEstatePlanning: false,
  shareProfileInformation: false,
  shareEmail: '',
  notes: '',
  ...over,
});

const family = [
  member({
    id: 's',
    fullName: 'Sipho Mokoena',
    relationship: 'spouse',
    dateOfBirth: '1982-02-02',
    isIncludedInEstatePlanning: true,
  }),
  member({
    id: 'l',
    fullName: 'Lerato Mokoena',
    relationship: 'child',
    dateOfBirth: '2014-08-19',
    isFinanciallyDependent: true,
    isIncludedInEstatePlanning: true,
  }),
];

function show(members = family, editing: string[] = []) {
  const props = {
    profileData: { familyMembers: members } as unknown as ProfileData,
    familyMembersInEditMode: new Set(editing),
    familyMemberToDelete: null,
    setFamilyMemberToDelete: vi.fn(),
    addFamilyMember: vi.fn(),
    updateFamilyMember: vi.fn(),
    saveFamilyMember: vi.fn(),
    editFamilyMember: vi.fn(),
    cancelEditFamilyMember: vi.fn(),
    confirmDeleteFamilyMember: vi.fn(),
    removeFamilyMember: vi.fn(),
  };
  render(<FamilySection {...props} />);
  return props;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-17T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('the client’s family', () => {
  it('says who depends on the client and reads each person plainly', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Family' })).toBeTruthy();
    expect(screen.getByText('1 person depends on you financially')).toBeTruthy();
    const lerato = screen.getByRole('listitem', { name: 'Lerato Mokoena' });
    expect(lerato.textContent).toContain('Child · 12 · born 19 Aug 2014');
    expect(lerato.textContent).toContain('Depends on you');
    expect(lerato.textContent).toContain('In your estate plan');
    const sipho = screen.getByRole('listitem', { name: 'Sipho Mokoena' });
    expect(sipho.textContent).toContain('Spouse · 44 · born 2 Feb 1982');
    expect(sipho.textContent).not.toContain('Depends on you');
  });

  it('edits and removes the person it names', () => {
    const props = show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Lerato Mokoena' }));
    expect(props.editFamilyMember).toHaveBeenCalledWith('l');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sipho Mokoena' }));
    expect(props.confirmDeleteFamilyMember).toHaveBeenCalledWith('s');
    fireEvent.click(screen.getByRole('button', { name: 'Add a family member' }));
    expect(props.addFamilyMember).toHaveBeenCalled();
  });

  it('keeps the edit form for the person being edited', () => {
    show(family, ['l']);
    const lerato = screen.getByRole('listitem', { name: 'Lerato Mokoena' });
    expect(within(lerato).getByLabelText('Full Name *')).toBeTruthy();
    expect(within(lerato).getByRole('button', { name: /Save/ })).toBeTruthy();
  });

  it('puts Save after the form and gives its fields 44px bordered targets', () => {
    // At 360px Cancel and Save beside the name squeezed it to one word a line,
    // and the dropdowns were short and had no border.
    show(family, ['l']);
    const lerato = screen.getByRole('listitem', { name: 'Lerato Mokoena' });
    const name = within(lerato).getByLabelText('Full Name *');
    const save = within(lerato).getByRole('button', { name: /Save/ });
    expect(name.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The checkbox's whole row is its label, so the row is the target.
    const dependent = within(lerato).getByRole('checkbox', { name: 'Financially dependent' });
    expect(dependent.parentElement?.className).toContain('min-h-[44px]');
    for (const el of lerato.querySelectorAll('button:not([role=checkbox]), input')) {
      expect(el.className, el.getAttribute('aria-label') ?? el.id).toMatch(
        /min-h-\[44px\]|size-\[44px\]/,
      );
    }
    for (const trigger of within(lerato).getAllByRole('combobox')) {
      expect(trigger.className).toContain('border-[#8c8577]');
    }
  });

  it('gives every button a 44px target', () => {
    // The root font is 14px, so rem sizes like h-9 fall short in the browser.
    show();
    for (const el of document.querySelectorAll('button')) {
      expect(el.className, el.getAttribute('aria-label') ?? el.textContent ?? '').toMatch(
        /min-h-\[44px\]|size-\[44px\]/,
      );
    }
  });
});
