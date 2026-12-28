import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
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

afterEach(() => vi.useRealTimers());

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

  // Counted seven days on from today, the five days ran into a weekend.
  it.each([
    ['a Monday', '2026-11-02', '9 Nov'],
    ['a Thursday', '2026-11-05', '9 Nov'],
    ['a Sunday', '2026-11-08', '9 Nov'],
  ])('offers the working days of next week on %s, up to three times', (_, today, monday) => {
    vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date(`${today}T08:00:00`));
    auth.user.adviserAssigned = true;
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Schedule a meeting' }));
    const slots = within(screen.getByRole('group', { name: 'Available time slots' }));
    const times = slots.getAllByRole('button');
    expect(times).toHaveLength(40);
    expect(times[0].textContent).toContain(monday);
    expect(slots.queryByRole('button', { name: /Saturday|Sunday/ })).toBeNull();
    for (const time of times.slice(0, 4)) fireEvent.click(time);
    expect(slots.getAllByRole('button', { pressed: true })).toEqual(times.slice(0, 3));
  });

  it('says the adviser is being assigned, with no one shown, before one is', () => {
    auth.user.adviserAssigned = false;
    open();
    expect(screen.getByText('Your adviser is being assigned')).toBeTruthy();
    expect(screen.queryByText(FOUNDER.name)).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});
