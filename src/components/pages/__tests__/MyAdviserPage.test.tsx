import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { COMPANY, FOUNDER } from '@/config/companyFacts';

const auth = vi.hoisted(() => ({ user: { id: 'c1', adviserAssigned: true } }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => auth }));

const { MyAdviserPage } = await import('../MyAdviserPage');

function open() {
  return render(
    <MemoryRouter>
      <MyAdviserPage />
    </MemoryRouter>,
  );
}

describe('My adviser', () => {
  it('shows the adviser beside how to reach them, every action a full-size tap', () => {
    auth.user.adviserAssigned = true;
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'My adviser' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: FOUNDER.name })).toBeTruthy();
    expect(screen.getByText(`FSCA-authorised FSP ${COMPANY.fspNumber}`)).toBeTruthy();
    const reach = screen.getByRole('complementary', { name: 'Reach your adviser' });
    expect(
      within(reach)
        .getByRole('link', { name: /Office line/ })
        .getAttribute('href'),
    ).toBe(COMPANY.phone.tel);
    for (const name of ['Schedule a meeting', 'Message your adviser']) {
      expect(within(reach).getByRole('button', { name }).className).toContain('min-h-[44px]');
    }
    // No tabs of meetings and messages that were never recorded.
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('says the adviser is being assigned, with no one shown, before one is', () => {
    auth.user.adviserAssigned = false;
    open();
    expect(screen.getByText('Your adviser is being assigned')).toBeTruthy();
    expect(screen.queryByText(FOUNDER.name)).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});
