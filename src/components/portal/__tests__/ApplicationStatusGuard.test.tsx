import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ApplicationStatusGuard } from '../ApplicationStatusGuard';
import { SUPER_ADMIN_EMAIL } from '../../../utils/auth/constants';
import { useAuth } from '../../auth/AuthContext';

const mockUser = {
  id: 'super-admin-id',
  email: SUPER_ADMIN_EMAIL,
  firstName: 'Shawn',
  lastName: 'Francisco',
  role: 'super_admin',
  accountStatus: 'approved',
};

vi.mock('../../auth/AuthContext', () => ({
  useAuth: vi.fn(() => ({ user: mockUser })),
}));

// The guard resolves the session JWT via the central API client
// (SECURITY-AUDIT C-8) — stub it so no real Supabase client is constructed.
vi.mock('../../../utils/api/client', () => ({
  api: {
    getAccessToken: vi.fn().mockResolvedValue('test-session-token'),
  },
}));

describe('ApplicationStatusGuard', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);

        if (url.includes('/profile/personal-info')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                personalClientEnabled: true,
                accountStatus: 'approved',
              },
            }),
            { status: 200 },
          );
        }

        if (url.includes('/applications/')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { status: 'approved' },
            }),
            { status: 200 },
          );
        }

        if (url.includes('/integrations/policies')) {
          return new Response(JSON.stringify({ policies: [] }), { status: 200 });
        }

        return new Response('Not found', { status: 404 });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('allows super admin personal client view when personalClientEnabled is true', async () => {
    render(
      <ApplicationStatusGuard requireApproved>
        <div>Dashboard content</div>
      </ApplicationStatusGuard>,
    );

    await waitFor(() => {
      expect(screen.getByText('Dashboard content')).toBeTruthy();
    });
    // An address in a request would stand in the server's logs.
    const requests = vi
      .mocked(fetch)
      .mock.calls.map(([input]) => decodeURIComponent(String(input)));
    expect(requests.filter((request) => request.includes('@'))).toEqual([]);
  });

  it('blocks super admin when personal client profile is not enabled', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);

        if (url.includes('/profile/personal-info')) {
          return new Response(JSON.stringify({ success: true, data: { role: 'super_admin' } }), {
            status: 200,
          });
        }

        if (url.includes('/applications/')) {
          return new Response(JSON.stringify({ success: true, data: null }), { status: 200 });
        }

        return new Response('Not found', { status: 404 });
      }),
    );

    render(
      <ApplicationStatusGuard requireApproved>
        <div>Dashboard content</div>
      </ApplicationStatusGuard>,
    );

    await waitFor(() => {
      expect(screen.getByText('Personal Client Profile Not Enabled')).toBeTruthy();
    });
    expect(screen.queryByText('Dashboard content')).toBeNull();
  });

  it('sends an administrator who is no client to the admin, not to an application', async () => {
    const administrator = { ...mockUser, email: 'sanele@example.test', role: 'admin' };
    vi.mocked(useAuth).mockReturnValue({ user: administrator } as never);
    const open = () =>
      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route path="/admin" element={<p>The admin</p>} />
            <Route
              path="/dashboard"
              element={
                <ApplicationStatusGuard>
                  <p>Their own portal</p>
                </ApplicationStatusGuard>
              }
            />
          </Routes>
        </MemoryRouter>,
      );

    // One who is an approved client as well keeps the portal.
    open();
    expect(await screen.findByText('Their own portal')).toBeDefined();
    cleanup();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    );
    open();
    expect(await screen.findByText('The admin')).toBeDefined();
    expect(screen.queryByText(/Under Review/)).toBeNull();
    vi.mocked(useAuth).mockReturnValue({ user: mockUser } as never);
  });

  it('does not tell a client they are under review when the application could not be read', async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: { ...mockUser, email: 'client@example.test', role: 'client' },
    } as unknown as ReturnType<typeof useAuth>);
    let down = true;
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
        down && String(input).includes('/applications/')
          ? new Response(JSON.stringify({ error: 'Unavailable' }), { status: 503 })
          : answer(input, init),
      ),
    );
    render(<ApplicationStatusGuard>Dashboard content</ApplicationStatusGuard>);
    expect(await screen.findByText('Error Loading Account')).toBeTruthy();
    expect(screen.queryByText('Application Under Review')).toBeNull();

    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByText('Dashboard content')).toBeTruthy();
  });

  it.each([
    ['approved', null, 'Dashboard content'],
    ['approved', 'submitted', 'Application Under Review'],
    ['submitted_for_review', null, 'Application Under Review'],
  ])(
    'account %s with an application that is %s: shows "%s"',
    async (accountStatus, applicationStatus, shown) => {
      vi.mocked(useAuth).mockReturnValue({
        user: { ...mockUser, email: 'client@example.test', role: 'client' },
      } as unknown as ReturnType<typeof useAuth>);
      const application = applicationStatus && { status: applicationStatus };
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) =>
          String(input).includes('/applications/')
            ? new Response(JSON.stringify({ success: true, data: application }))
            : new Response(JSON.stringify({ success: true, data: { accountStatus } })),
        ),
      );
      render(<ApplicationStatusGuard>Dashboard content</ApplicationStatusGuard>);
      expect(await screen.findByText(shown)).toBeTruthy();
    },
  );
});
