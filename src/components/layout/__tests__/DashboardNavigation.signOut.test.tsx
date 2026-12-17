/**
 * The phone sign-out button sits on the dark nav bar. The outline button's
 * white background made its white text invisible.
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn() }) }));
vi.mock('../../client/communication/hooks/useCommunications', () => ({
  useCommunications: () => ({ data: [] }),
}));

const { DashboardNavigation } = await import('../DashboardNavigation');

it('draws the phone sign-out button on the dark bar, not on white', () => {
  render(
    <MemoryRouter>
      <DashboardNavigation />
    </MemoryRouter>,
  );
  const signOut = screen.getByRole('button', { name: 'Sign out' });
  expect(signOut.className).toContain('bg-transparent');
  expect(signOut.className).toContain('min-h-[44px]');
});
