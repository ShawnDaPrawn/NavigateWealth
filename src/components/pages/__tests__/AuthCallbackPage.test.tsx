import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AuthCallbackPage from '../AuthCallbackPage';

const { auth, navigate } = vi.hoisted(() => ({
  auth: { exchangeCodeForSession: vi.fn(), setSession: vi.fn(), getSession: vi.fn() },
  navigate: vi.fn(),
}));
vi.mock('react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@/utils/supabase/client', () => ({ getSupabaseClient: () => ({ auth }) }));
vi.mock('@/utils/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn() } }));

const session = { user: { email: 'client@example.com' } };
const signedIn = { data: { session }, error: null };
const signedOut = { data: { session: null }, error: null };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  auth.exchangeCodeForSession.mockResolvedValue(signedIn);
  auth.setSession.mockResolvedValue(signedIn);
  auth.getSession.mockResolvedValue(signedIn);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openCallback(params: string) {
  // Capture hard redirects without asking jsdom to navigate.
  const { href, search, hash } = new URL('/auth/callback' + params, 'https://example.com');
  const location = { href, search, hash };
  vi.stubGlobal('window', Object.create(window, { location: { value: location } }));
  await act(async () => {
    render(<AuthCallbackPage />);
  });
  return location;
}

describe('email verification and password setup', () => {
  it('prefers the authorization code over fragments and waits for the session before navigating', async () => {
    const exchange = Promise.withResolvers<typeof signedIn>();
    auth.exchangeCodeForSession.mockReturnValueOnce(exchange.promise);
    const location = await openCallback(
      '?code=signup%2Bcode#access_token=ignored&refresh_token=ignored',
    );
    expect(screen.getByRole('status', { name: 'Verifying email' })).toBeTruthy();
    expect(auth.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith('signup+code');
    expect(auth.setSession).not.toHaveBeenCalled();
    await act(async () => {
      exchange.resolve(signedIn);
    });
    expect(screen.getByRole('alert').textContent).toMatch(/verified successfully/);
    expect(location.href).toContain('/auth/callback');
    vi.advanceTimersByTime(1500);
    expect(location.href).toBe('/application');
  });

  it('installs both implicit session tokens for a signup before continuing to the application', async () => {
    const location = await openCallback('#access_token=access&refresh_token=refresh&type=signup');
    expect(auth.setSession).toHaveBeenCalledExactlyOnceWith({
      access_token: 'access',
      refresh_token: 'refresh',
    });
    vi.advanceTimersByTime(1500);
    expect(location.href).toBe('/application');
  });

  it.each([
    ['a recovery code', '?code=reset&type=recovery', false],
    ['a personnel invite', '?code=invite&type=invite', false],
    ['an implicit recovery', '#type=recovery&access_token=access&refresh_token=refresh', false],
    ['an invitation hash', '#type=invite&token_hash=invite', false],
    ['a staff session marked as invited', '?code=staff', true],
  ] as const)('opens password setup for %s', async (_, params, invited) => {
    if (invited) {
      auth.exchangeCodeForSession.mockResolvedValueOnce({
        data: { session: { user: { user_metadata: { invited: true } } } },
      });
    }
    const location = await openCallback(params);
    expect(screen.getByRole('alert').textContent).toContain('password');
    vi.advanceTimersByTime(1500);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/reset-password', {
      replace: true,
      state: { fromInvite: true },
    });
    expect(location.href).toContain('/auth/callback');
  });

  it('preserves an invitation when its session is still being established', async () => {
    auth.getSession.mockResolvedValueOnce(signedOut);
    await openCallback('?type=invite#token_hash=invite');
    expect(screen.getByRole('alert').textContent).toMatch(/Invitation verified/);
    vi.advanceTimersByTime(2000);
    expect(navigate).toHaveBeenCalledWith('/reset-password', {
      replace: true,
      state: { fromInvite: true },
    });
  });

  it.each(['#token_hash=verified&type=email', ''])(
    'sends an existing session to the verified page (%s)',
    async (params) => {
      const location = await openCallback(params);
      vi.advanceTimersByTime(1500);
      expect(auth.getSession).toHaveBeenCalledOnce();
      expect(location.href).toBe('/verification-success');
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it.each(['?type=signup#token_hash=verified', ''])(
    'asks a signed-out client to sign in after verification (%s)',
    async (params) => {
      auth.getSession.mockResolvedValueOnce(signedOut);
      await openCallback(params);
      expect(screen.getByRole('alert').textContent).toContain('Please sign in');
      vi.advanceTimersByTime(2000);
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/login', {
        replace: true,
        state: { verified: true, message: expect.stringContaining('verified') },
      });
    },
  );
});

describe('verification failures', () => {
  it.each([
    '?type=invite#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    '#access_token=x&refresh_token=y&type=invite',
    '?code=expired&type=recovery',
  ])('helps somebody who was invited to a new link, and leaves them there (%s)', async (params) => {
    auth.exchangeCodeForSession.mockResolvedValueOnce({ error: new Error('expired code') });
    auth.setSession.mockResolvedValueOnce({ error: new Error('invalid token') });
    await openCallback(params);
    expect(screen.getByRole('alert').textContent).toBe(
      'This link could not be used. It works once, and only for a limited time.',
    );
    const leads = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(leads).toEqual(['/forgot-password', '/login']);
    // Confirming an email address is a client's step, and helps nobody here.
    vi.advanceTimersByTime(60_000);
    expect(navigate).not.toHaveBeenCalled();
    // A link that ran out is no fault of the app, so it is not reported as one.
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    ['?code=expired', 'This verification link has expired'],
    ['#access_token=x&refresh_token=y', 'This verification link is invalid'],
    ['#error=denied&error_description=No+access', 'No access'],
    ['?error=cancelled', 'cancelled'],
  ])('shows a recovery link and waits before redirecting for %s', async (params, message) => {
    auth.exchangeCodeForSession.mockResolvedValueOnce({ error: new Error('expired code') });
    auth.setSession.mockResolvedValueOnce({ error: new Error('invalid token') });
    const location = await openCallback(params);
    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/verify-email');
    vi.advanceTimersByTime(4999);
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/verify-email', { replace: true });
    expect(location.href).toContain('/auth/callback');
  });
});
