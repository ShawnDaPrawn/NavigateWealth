/**
 * The portal frame (design: `Main`, `HomePhone`): five places on a desktop,
 * a bottom bar with Vasco on a phone, the unread count, and sign-out within
 * reach on both.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

const logout = vi.fn(async () => undefined);
vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'c1', firstName: 'Thandi', lastName: 'Mokoena', email: 't@example.com' },
    logout,
  }),
}));
vi.mock('../../../client/communication/hooks/useCommunications', () => ({
  useCommunications: () => ({
    data: [
      { id: 'a', read: false },
      { id: 'b', read: false },
      { id: 'c', read: true },
    ],
  }),
}));
vi.mock('../../../layout/DashboardFooter', () => ({
  DashboardFooter: () => <footer>FSP 54606</footer>,
}));

const { PortalShell } = await import('../PortalShell');

function shell(path = '/dashboard') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PortalShell>
        <p>page</p>
      </PortalShell>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  logout.mockClear();
});

describe('the portal frame', () => {
  it('wears the Navigator theme on <html> only while the portal is mounted', () => {
    const root = document.documentElement;
    expect(root.classList.contains('nw-portal-theme')).toBe(false);
    const { unmount } = shell();
    expect(root.classList.contains('nw-portal-theme')).toBe(true);
    unmount();
    expect(root.classList.contains('nw-portal-theme')).toBe(false);
  });

  it('marks the place the client is on, on both bars', () => {
    shell('/e-signatures');
    const [desktop, phone] = screen.getAllByRole('navigation', { name: 'Portal' });
    expect(
      within(desktop).getByRole('link', { name: 'Documents' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(
      within(phone).getByRole('link', { name: 'Documents' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(
      within(desktop).getByRole('link', { name: 'Home' }).getAttribute('aria-current'),
    ).toBeNull();
  });

  it('counts unread messages beside Messages, and flags them on the phone’s envelope', () => {
    shell();
    const [desktop] = screen.getAllByRole('navigation', { name: 'Portal' });
    expect(within(desktop).getByLabelText('2 unread')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Messages, 2 unread' })).toBeTruthy();
  });

  it('puts Vasco in the middle of the phone’s bar', () => {
    shell();
    const [, phone] = screen.getAllByRole('navigation', { name: 'Portal' });
    const labels = within(phone)
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(labels).toEqual(['Home', 'Policies', 'Vasco', 'Documents', 'Profile']);
  });

  it('gives every link on the phone’s bars a 44px target', () => {
    shell();
    const [, phone] = screen.getAllByRole('navigation', { name: 'Portal' });
    for (const a of within(phone).getAllByRole('link')) {
      expect(a.className).toContain('min-h-12');
    }
    expect(screen.getByRole('link', { name: 'Messages, 2 unread' }).className).toContain(
      'size-[44px]',
    );
  });

  it('keeps sign-out in the initials menu, so a phone can reach it', async () => {
    shell();
    const [menu] = screen.getAllByRole('button', { name: /Thandi Mokoena, profile and sign out/ });
    expect(menu.textContent).toBe('TM');
    fireEvent.pointerDown(menu, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('leaves the bottom bar off the will builder', () => {
    shell('/dashboard/estate-planning/will');
    expect(screen.getAllByRole('navigation', { name: 'Portal' })).toHaveLength(1);
  });
});
