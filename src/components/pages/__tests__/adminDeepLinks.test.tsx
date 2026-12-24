import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider, MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import { AdminDashboardPage } from '../AdminDashboardPage';
import { LinkedInCallbackPage } from '../LinkedInCallbackPage';

const { can, handleCallback } = vi.hoisted(() => ({
  can: vi.fn(() => false),
  handleCallback: vi.fn(),
}));
vi.mock('@/components/admin/AdminLayout', () => ({
  AdminLayout: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock('@/components/admin/modules/personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ can }),
}));
vi.mock('@/components/admin/modules/social-media', () => ({ linkedinApi: { handleCallback } }));

it('checks permissions on a direct module link and drops its client ID on return', () => {
  const router = createMemoryRouter([{ path: '/admin', element: <AdminDashboardPage /> }], {
    initialEntries: ['/admin?module=clients&clientId=client-1'],
  });
  render(<RouterProvider router={router} />);
  expect(can).toHaveBeenCalledWith('clients');
  fireEvent.click(screen.getByText('Back to Dashboard'));
  expect(router.state.location.search).toBe('');
  expect(can).toHaveBeenCalledWith('dashboard');
});

it.each([
  ['?code=sample', /Missing authorization code or state/],
  ['?error=cancelled&error_description=Denied', /Denied/],
] as const)('does not exchange incomplete callback data %s', (query, error) => {
  handleCallback.mockClear();
  render(
    <MemoryRouter initialEntries={['/' + query]}>
      <LinkedInCallbackPage />
    </MemoryRouter>,
  );
  expect(screen.getByText(error)).toBeTruthy();
  expect(handleCallback).not.toHaveBeenCalled();
});

it('exchanges the code with its state and surfaces an expired response', async () => {
  handleCallback.mockResolvedValueOnce({ success: false, error: 'Expired request' });
  render(
    <MemoryRouter initialEntries={['/?code=sample&state=state1']}>
      <LinkedInCallbackPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Expired request')).toBeTruthy();
  expect(handleCallback).toHaveBeenCalledWith(
    'sample',
    'state1',
    window.location.origin + '/auth/linkedin/callback',
  );
});
