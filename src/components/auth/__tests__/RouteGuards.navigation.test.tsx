import { render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import {
  AdminRoute,
  ApplicationRoute,
  DashboardRoute,
  DeclinedRoute,
  FlexibleRoute,
  OnboardingRoute,
  PendingRoute,
  ProtectedRoute,
  PublicRoute,
  StatusBasedRoute,
  type AccountStatus,
} from '../RouteGuards';

const useAuth = vi.hoisted(() => vi.fn());
vi.mock('../AuthContext', () => ({ useAuth }));
vi.mock('@/utils/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn() } }));

type User = { role: string; accountStatus?: AccountStatus; applicationStatus?: string };
const approved = { role: 'client', accountStatus: 'approved' } as const;
const pending = { role: 'client', accountStatus: 'submitted_for_review' } as const;
const admin = { role: 'admin' };
const entry = '/requested?tab=holdings#summary';
const content = 'Requested content';

function visit(element: ReactElement, user: User | null, isLoading = false) {
  useAuth.mockReturnValue({ user, isAuthenticated: !!user, isLoading });
  const router = createMemoryRouter(
    [
      { path: '/requested', element },
      { path: '*', element: <p>Redirected</p> },
    ],
    { initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function expectRedirect(element: ReactElement, user: User | null, destination: string) {
  const router = visit(element, user);
  await waitFor(() => expect(router.state.location.pathname).toBe(destination));
  expect(router.state.historyAction).toBe('REPLACE');
  expect(screen.queryByText(content)).toBeNull();
  return router.state.location.state;
}

const guarded = {
  admin: <AdminRoute>{content}</AdminRoute>,
  application: <ApplicationRoute>{content}</ApplicationRoute>,
  dashboard: <DashboardRoute>{content}</DashboardRoute>,
  declined: <DeclinedRoute>{content}</DeclinedRoute>,
  onboarding: <OnboardingRoute>{content}</OnboardingRoute>,
  pending: <PendingRoute>{content}</PendingRoute>,
  protected: <ProtectedRoute>{content}</ProtectedRoute>,
  status: <StatusBasedRoute requiredStatus="any">{content}</StatusBasedRoute>,
};
const publicPage = <PublicRoute>{content}</PublicRoute>;

describe('routing while authentication resolves', () => {
  it.each(Object.entries({ ...guarded, public: publicPage }))(
    'holds the %s route without showing content or redirecting',
    (_, element) => {
      const router = visit(element, null, true);
      expect(screen.getByRole('status')).toBeTruthy();
      expect(screen.queryByText(content)).toBeNull();
      expect(router.state.location.pathname).toBe('/requested');
    },
  );

  it.each(Object.entries(guarded))(
    'sends anonymous %s visitors to login',
    async (name, element) => {
      const state = await expectRedirect(element, null, '/login');
      if (name === 'protected') {
        expect(state).toMatchObject({
          from: { pathname: '/requested', search: '?tab=holdings', hash: '#summary' },
        });
      }
    },
  );
});

describe('client and staff destinations', () => {
  it.each([
    ['a signed-out visitor on a public page', publicPage, null],
    ['an anonymous visitor on a flexible page', <FlexibleRoute>{content}</FlexibleRoute>, null],
    ['a client on an ordinary protected page', guarded.protected, pending],
    ['an administrator in the admin area', guarded.admin, admin],
    ['a super administrator on the dashboard', guarded.dashboard, { role: 'super_admin' }],
    ['an approved client on the dashboard', guarded.dashboard, approved],
    ['a legacy approval', guarded.dashboard, { role: 'client', applicationStatus: 'approved' }],
    ['a new client starting onboarding', guarded.onboarding, { role: 'client' }],
    [
      'a client resuming a draft',
      guarded.application,
      { role: 'client', accountStatus: 'application_in_progress' },
    ],
    [
      'a declined client resubmitting',
      guarded.application,
      { role: 'client', accountStatus: 'declined' },
    ],
    [
      'a client viewing the decision',
      guarded.declined,
      { role: 'client', accountStatus: 'declined' },
    ],
    ['a client awaiting review', guarded.pending, pending],
    ['any authenticated user', guarded.status, pending],
  ] as const)('admits %s', (_, element, user) => {
    visit(element, user);
    expect(screen.getByText(content)).toBeTruthy();
  });

  it.each([
    ['public page', publicPage, admin, '/admin'],
    ['admin area', guarded.admin, pending, '/dashboard/pending'],
    [
      'dashboard with a superseded approval',
      guarded.dashboard,
      { ...pending, applicationStatus: 'approved' },
      '/dashboard/pending',
    ],
    [
      'application without an account type',
      guarded.application,
      { role: 'client', accountStatus: 'no_application' },
      '/onboarding/choose-account',
    ],
    ['application under review', guarded.application, pending, '/dashboard/pending'],
    ['onboarding after approval', guarded.onboarding, approved, '/dashboard'],
    ['declined page after approval', guarded.declined, approved, '/dashboard'],
    ['pending page after approval', guarded.pending, approved, '/dashboard'],
  ] as const)(
    'replaces the %s entry with the correct destination',
    async (_, element, user, path) => {
      await expectRedirect(element, user, path);
    },
  );

  it('lets staff bypass an explicit status only when enabled', async () => {
    await expectRedirect(
      <StatusBasedRoute requiredStatus="approved">{content}</StatusBasedRoute>,
      admin,
      '/admin',
    );
    visit(
      <StatusBasedRoute requiredStatus="approved" allowAdmin>
        {content}
      </StatusBasedRoute>,
      admin,
    );
    expect(screen.getByText(content)).toBeTruthy();
  });

  it('accepts a listed status and redirects an unlisted client', async () => {
    const page = (
      <StatusBasedRoute requiredStatus={['declined', 'submitted_for_review']}>
        {content}
      </StatusBasedRoute>
    );
    await expectRedirect(page, approved, '/dashboard');
    visit(page, pending);
    expect(screen.getByText(content)).toBeTruthy();
  });
});
