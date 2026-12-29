import { describe, expect, it } from 'vitest';
import { newEntry } from '@/shared/client-profile/profileEntries';
import {
  PROFILE_GROUPS,
  profileSectionFromTab,
  profileSectionHint,
  profileSectionLabel,
} from '../profileSections';

describe('profile sections', () => {
  it('keeps every section the profile had, grouped, with sign-in as a link', () => {
    const ids = PROFILE_GROUPS.flatMap((g) => g.items.flatMap((i) => ('id' in i ? [i.id] : [])));
    expect(ids.sort()).toEqual(
      [
        'address',
        'assets',
        'banking',
        'budgeting',
        'compliance',
        'contact',
        'employment',
        'family',
        'health',
        'identity',
        'personal',
        'planning',
        'risk',
      ].sort(),
    );
    expect(PROFILE_GROUPS.map((g) => g.label)).toEqual([
      'About you',
      'Your people',
      'Your money',
      'Planning',
      'Account',
    ]);
    expect(PROFILE_GROUPS.at(-1)?.items[0]).toEqual({
      href: '/security',
      label: 'Sign-in and security',
    });
  });

  it('opens the section a ?tab= link names, and nothing for one it does not know', () => {
    expect(profileSectionFromTab('budgeting')).toBe('budgeting');
    expect(profileSectionFromTab('security')).toBeNull();
    expect(profileSectionFromTab(null)).toBeNull();
    expect(profileSectionLabel('assets')).toBe('What you own and owe');
  });

  it('hints only at what the profile records', () => {
    const data = {
      familyMembers: ['Ann', 'Ben', 'Cas'].map((fullName) => ({ fullName })),
      // The second one is a form that "Add" has just opened.
      bankAccounts: [{ bankName: 'Capitec' }, newEntry('bankAccounts')],
      riskAssessment: { riskCategory: 'Moderate' },
      netIncome: 40_000,
      budgetExpenses: [{ id: 'a', description: 'Groceries', amount: 6_000, category: 'needs' }],
      liabilities: [{ id: 'l', name: 'Home loan', type: 'Home Loan', monthlyPayment: 14_000 }],
    };
    expect(profileSectionHint('family', data)).toBe('3 people');
    expect(profileSectionHint('banking', data)).toBe('1 account');
    expect(profileSectionHint('risk', data)).toBe('Moderate');
    expect(profileSectionHint('budgeting', data)).toBe('Needs 50%');
    expect(profileSectionHint('personal', data)).toBeNull();
  });

  it('says nothing where nothing is recorded', () => {
    const empty = { riskAssessment: { riskCategory: '' }, netIncome: 0 };
    for (const id of ['family', 'banking', 'risk', 'budgeting'] as const) {
      expect(profileSectionHint(id, empty)).toBeNull();
    }
    // Lines but no take-home pay: no share to give.
    expect(
      profileSectionHint('budgeting', {
        budgetExpenses: [{ id: 'a', description: 'Rent', amount: 9_000, category: 'needs' }],
      }),
    ).toBeNull();
  });
});
