/**
 * The profile's sections are grouped, open from a `?tab=` link, and on a
 * phone the list is the page until a section is chosen (design: `Profile`).
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'client-1', email: 'client@example.com' }, updateUser: vi.fn() }),
}));

vi.mock('../profile/hooks/useProfileManager', () => ({
  useProfileManager: () => ({
    initialLoading: false,
    isLoading: false,
    isDirty: false,
    saveSuccess: false,
    handleSave: vi.fn(),
    handleDiscard: vi.fn(),
    handleInputChange: vi.fn(),
    profileData: {
      netIncome: 40_000,
      liabilities: [],
      familyMembers: ['Ann', 'Ben', 'Cara'].map((fullName) => ({ id: fullName, fullName })),
      bankAccounts: ['One', 'Two'].map((bankName) => ({ id: bankName, bankName })),
      riskAssessment: { riskCategory: 'Moderate' },
      budgetExpenses: [],
    },
  }),
}));

vi.mock('../portfolio/hooks', () => ({
  usePortfolioSummary: () => ({ data: undefined, isLoading: false, error: null }),
}));

// Each section stands in as a marker: this test is about getting to them.
vi.mock('../profile/sections', () => {
  const marker = (name: string) => () => <div data-testid={`section-${name}`} />;
  return {
    PersonalInfoSection: marker('personal'),
    ContactDetailsSection: marker('contact'),
    IdentitySection: marker('identity'),
    AddressSection: marker('address'),
    EmploymentSection: marker('employment'),
    HealthSection: marker('health'),
    FamilySection: marker('family'),
    BankingSection: marker('banking'),
    AssetsLiabilitiesSection: marker('assets'),
    RiskProfileSection: marker('risk'),
  };
});
vi.mock('../../portal/budget/BudgetPlan', () => ({
  BudgetPlan: () => <div data-testid="section-budgeting" />,
}));

const { ProfilePage } = await import('../ProfilePage');

function open(url = '/profile') {
  const router = createMemoryRouter(
    [
      { path: '/profile', element: <ProfilePage /> },
      { path: '/security', element: <div>Security page</div> },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const visible = (el: HTMLElement | null) => {
  // Visible below lg unless a wrapper carries a bare `hidden` class.
  for (let node = el; node; node = node.parentElement) {
    if (node.className?.toString().split(' ').includes('hidden')) return false;
  }
  return true;
};

describe('client profile navigation', () => {
  it('groups the sections and says what each one holds', () => {
    open();
    const nav = screen.getByRole('navigation', { name: 'Profile sections' });
    expect(
      within(nav)
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['About you', 'Your people', 'Your money', 'Planning', 'Account']);
    expect(within(nav).getByRole('button', { name: /Family/ }).textContent).toContain('3 people');
    expect(within(nav).getByRole('button', { name: /Bank accounts/ }).textContent).toContain(
      '2 accounts',
    );
    expect(within(nav).getByRole('button', { name: /Risk profile/ }).textContent).toContain(
      'Moderate',
    );
    expect(
      within(nav).getByRole('link', { name: 'Sign-in and security' }).getAttribute('href'),
    ).toBe('/security');
  });

  it('shows the list first on a phone, then the section, then back', () => {
    open();
    const nav = screen.getByRole('navigation', { name: 'Profile sections' });
    expect(visible(nav)).toBe(true);
    expect(visible(screen.getByTestId('section-personal'))).toBe(false);

    fireEvent.click(within(nav).getByRole('button', { name: /Family/ }));
    expect(visible(screen.getByTestId('section-family'))).toBe(true);
    expect(visible(nav)).toBe(false);
    expect(
      within(nav)
        .getByRole('button', { name: /Family/ })
        .getAttribute('aria-current'),
    ).toBe('page');

    fireEvent.click(screen.getByRole('button', { name: 'Back to all of your profile' }));
    expect(visible(nav)).toBe(true);
  });

  it('opens the section a link names, even the one shown first', () => {
    open('/profile?tab=budgeting');
    expect(visible(screen.getByTestId('section-budgeting'))).toBe(true);

    // Personal details is open behind the list; choosing it must still show it.
    open('/profile');
    const nav = screen.getAllByRole('navigation', { name: 'Profile sections' }).at(-1)!;
    fireEvent.click(within(nav).getByRole('button', { name: /Personal details/ }));
    expect(visible(screen.getAllByTestId('section-personal').at(-1)!)).toBe(true);
  });

  it('ignores a ?tab= it does not know and starts at the list', () => {
    open('/profile?tab=nonsense');
    expect(visible(screen.getByRole('navigation', { name: 'Profile sections' }))).toBe(true);
    expect(screen.getByTestId('section-personal')).toBeTruthy();
  });

  it('gives every row in the list a 44px target', () => {
    open();
    const nav = screen.getByRole('navigation', { name: 'Profile sections' });
    for (const el of nav.querySelectorAll('button, a')) {
      expect(el.className, el.textContent ?? '').toContain('min-h-[44px]');
    }
    expect(screen.getByRole('button', { name: 'Back to all of your profile' }).className).toContain(
      'min-h-[44px]',
    );
  });
});
