/**
 * A profile that could not be read must not look like an empty one: the client
 * would type everything in again, and the save would refuse it.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, getSession } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn() },
  getSession: vi.fn(),
}));

vi.mock('@/utils/auth/authService', () => ({ getSession }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'client-1', email: 'client@example.com' }, updateUser: vi.fn() }),
}));
vi.mock('../portfolio/hooks', () => ({
  usePortfolioSummary: () => ({ data: undefined, isLoading: false, error: null }),
}));

const { ProfilePage } = await import('../ProfilePage');

function open() {
  const router = createMemoryRouter([{ path: '/profile', element: <ProfilePage /> }], {
    initialEntries: ['/profile?tab=personal'],
  });
  render(<RouterProvider router={router} />);
}

beforeEach(() => {
  vi.resetAllMocks();
  getSession.mockResolvedValue({ access_token: 'session', user: { id: 'client-1' } });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('a profile that could not be loaded', () => {
  it('says so instead of showing an empty form, and loads it on Try again', async () => {
    api.get.mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { statusCode: 503 }));
    open();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Your profile could not be loaded');
    expect(screen.queryByLabelText(/First Name/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();

    api.get.mockResolvedValueOnce({ success: true, data: { firstName: 'Test', lastName: 'Lee' } });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect((await screen.findByLabelText<HTMLInputElement>(/Last Name/)).value).toBe('Lee');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the empty form when the client has no profile yet', async () => {
    api.get.mockRejectedValueOnce(
      Object.assign(new Error('Profile not found'), { statusCode: 404 }),
    );
    open();

    expect(await screen.findByLabelText(/First Name/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
