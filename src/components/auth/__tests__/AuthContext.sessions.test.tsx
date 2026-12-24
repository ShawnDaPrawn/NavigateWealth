import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import type { AppUser, AuthCallback, AuthUser } from '@/utils/auth/types';
import { ProfileAccessError } from '@/utils/auth/profileService';
import { AUTH_SESSION_EXPIRED_EVENT } from '@/utils/api/client';
import { AuthProvider, useAuth } from '../AuthContext';

const auth = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
  loadUserProfile: vi.fn(),
  updateUserProfile: vi.fn(),
  onLogoutBroadcast: vi.fn(),
  broadcastLogout: vi.fn(),
  unsubscribeLogout: vi.fn(),
}));

vi.mock('@/utils/auth', () => ({
  getSupabaseClient: () => ({ auth: { getSession: auth.getSession } }),
  signOut: auth.signOut,
  onAuthStateChange: auth.onAuthStateChange,
}));
vi.mock('@/utils/auth/sessionSync', () => ({
  onLogoutBroadcast: auth.onLogoutBroadcast,
  broadcastLogout: auth.broadcastLogout,
}));
vi.mock('@/utils/auth/profileService', async (original) => ({
  ...(await original<typeof import('@/utils/auth/profileService')>()),
  loadUserProfile: auth.loadUserProfile,
  updateUserProfile: auth.updateUserProfile,
}));
vi.mock('@/utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ AUTH_SESSION_EXPIRED_EVENT: 'expired-session' }));
vi.mock('@/utils/logger', () => ({ logger: { info: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const identity: AuthUser = {
  id: 'client-a',
  email: 'alex@example.com',
  emailConfirmed: true,
  createdAt: '2026-01-02',
};
const profile: AppUser = {
  id: identity.id,
  email: identity.email,
  firstName: 'Alex',
  lastName: 'Ng',
  role: 'client',
  accountStatus: 'application_in_progress',
};

function mount() {
  const hook = renderHook(useAuth, { wrapper: AuthProvider });
  const emit: AuthCallback = auth.onAuthStateChange.mock.calls[0][0];
  const logoutElsewhere: () => Promise<void> = auth.onLogoutBroadcast.mock.calls[0][0];
  return { ...hook, emit, logoutElsewhere };
}

async function signedIn() {
  const hook = mount();
  await act(async () => hook.emit(identity, { event: 'INITIAL_SESSION' }));
  expect(hook.result.current.user).toEqual(profile);
  return hook;
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.onAuthStateChange.mockReturnValue({ unsubscribe: auth.unsubscribe });
  auth.onLogoutBroadcast.mockReturnValue(auth.unsubscribeLogout);
  auth.signOut.mockResolvedValue(undefined);
  auth.loadUserProfile.mockResolvedValue(profile);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('loading a session', () => {
  it('shares one profile lookup between initial sign-in events and reuses the session hints', async () => {
    const profileLoad = Promise.withResolvers<AppUser>();
    auth.loadUserProfile.mockReturnValueOnce(profileLoad.promise);
    const { result, emit, unmount } = mount();
    const supabaseUser = {
      id: identity.id,
      email: identity.email,
      user_metadata: {},
      app_metadata: {},
      created_at: identity.createdAt,
      aud: 'authenticated',
    };
    const initial = emit(identity, {
      event: 'INITIAL_SESSION',
      supabaseUser,
      accessToken: 'session-hint',
    });
    const signIn = emit(identity, { event: 'SIGNED_IN' });
    expect(result.current).toMatchObject({ isLoading: true, isAuthenticated: false });
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(auth.loadUserProfile).toHaveBeenCalledExactlyOnceWith(
      identity.id,
      identity.email,
      supabaseUser,
      'session-hint',
    );
    await act(async () => {
      profileLoad.resolve(profile);
      await Promise.all([initial, signIn]);
    });
    expect(result.current).toMatchObject({
      user: profile,
      isLoading: false,
      isAuthenticated: true,
    });
    await act(async () => emit(identity, { event: 'TOKEN_REFRESHED' }));
    expect(auth.loadUserProfile).toHaveBeenCalledOnce();
    unmount();
    expect(auth.unsubscribe).toHaveBeenCalledOnce();
    expect(auth.unsubscribeLogout).toHaveBeenCalledOnce();
  });

  it('discards a late profile after switching accounts', async () => {
    const first = Promise.withResolvers<AppUser>();
    const other = { ...identity, id: 'client-b', email: 'lee@example.com' };
    const otherProfile = { ...profile, id: other.id, email: other.email, firstName: 'Lee' };
    auth.loadUserProfile.mockReturnValueOnce(first.promise).mockResolvedValueOnce(otherProfile);
    const { result, emit } = mount();
    const initial = emit(identity, { event: 'INITIAL_SESSION' });
    await act(async () => emit(other, { event: 'SIGNED_IN' }));
    await act(async () => {
      first.resolve(profile);
      await initial;
    });
    expect(result.current.user).toEqual(otherProfile);
  });

  it('clears an interrupted second-factor challenge without constructing a fallback profile', async () => {
    auth.loadUserProfile.mockRejectedValueOnce(
      new ProfileAccessError('Verify', 'TWO_FACTOR_REQUIRED', 403),
    );
    const { result, emit } = mount();
    await act(async () => emit(identity, { event: 'INITIAL_SESSION' }));
    expect(result.current).toMatchObject({ isLoading: false, isAuthenticated: false, user: null });
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledOnce();
    await act(async () => emit(identity, { event: 'SIGNED_IN' }));
    expect(result.current.user).toEqual(profile);
  });

  it('bounds both the profile wait and the session snapshot wait, then uses a basic client profile', async () => {
    vi.useFakeTimers();
    auth.loadUserProfile.mockReturnValueOnce(new Promise(() => {}));
    auth.getSession.mockReturnValueOnce(new Promise(() => {}));
    const { result, emit } = mount();
    const loading = emit(identity, { event: 'INITIAL_SESSION' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });
    expect(auth.getSession).toHaveBeenCalledOnce();
    expect(result.current.isLoading).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      await loading;
    });
    expect(result.current).toMatchObject({
      isLoading: false,
      user: { id: identity.id, role: 'client', accountStatus: 'no_application' },
    });
  });

  it('uses session metadata during a profile outage and replaces it on refresh', async () => {
    auth.loadUserProfile.mockRejectedValueOnce(new Error('offline'));
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { user_metadata: { role: 'admin' } } } },
    });
    const { result, emit } = mount();
    await act(async () => emit(identity, { event: 'INITIAL_SESSION' }));
    expect(result.current.user).toMatchObject({ id: identity.id, role: 'admin' });
    const staffProfile = { ...profile, role: 'admin', accountStatus: 'approved' };
    auth.loadUserProfile.mockResolvedValueOnce(staffProfile);
    await act(async () => result.current.refreshUser());
    expect(result.current.user).toEqual(staffProfile);
  });
});

describe('account changes', () => {
  it('persists edited fields and merges a new surname with the existing given name', async () => {
    const { result } = await signedIn();
    await act(async () =>
      result.current.updateUser({ lastName: 'Lee', accountType: 'personal', role: undefined }),
    );
    expect(auth.updateUserProfile).toHaveBeenCalledExactlyOnceWith(identity.id, {
      accountType: 'personal',
      lastName: 'Lee',
      personalInformation: { firstName: 'Alex', lastName: 'Lee' },
    });
    expect(result.current.user?.lastName).toBe('Lee');
  });

  it('restores the last committed profile when an optimistic name change fails', async () => {
    const save = Promise.withResolvers<void>();
    auth.updateUserProfile.mockReturnValueOnce(save.promise);
    const { result } = await signedIn();
    let update: Promise<void>;
    act(() => {
      update = result.current.updateUser({ firstName: 'Jamie' });
    });
    expect(result.current.user?.firstName).toBe('Jamie');
    await act(async () => {
      save.reject(new Error('offline'));
      await expect(update).rejects.toThrow('offline');
    });
    expect(result.current.user).toEqual(profile);
  });

  it.each([
    [undefined, 'approved', true],
    ['submitted_for_review', 'submitted_for_review', false],
  ] as const)(
    'assigns an adviser only on approval (input %s)',
    async (accountStatus, expected, adviserAssigned) => {
      const { result } = await signedIn();
      await act(async () => result.current.completeApplication({ accountStatus }));
      const changes = { accountStatus: expected, adviserAssigned };
      expect(result.current.user).toMatchObject(changes);
      expect(auth.updateUserProfile).toHaveBeenCalledExactlyOnceWith(identity.id, changes);
    },
  );
});

describe('ending a session', () => {
  it('clears the local user even after failed sign-out and ignores a late refresh', async () => {
    const { result, emit } = await signedIn();
    const lookup = Promise.withResolvers<AppUser>();
    auth.loadUserProfile.mockReturnValueOnce(lookup.promise);
    const refresh = result.current.refreshUser();
    auth.signOut.mockRejectedValueOnce(new Error('already signed out'));
    await act(async () => result.current.logout());
    expect(auth.broadcastLogout).toHaveBeenCalledOnce();
    await act(async () => {
      lookup.resolve(profile);
      await refresh;
      await emit(identity, { event: 'TOKEN_REFRESHED' });
    });
    expect(result.current.user).toBeNull();
    await act(async () => emit(null, { event: 'SIGNED_OUT' }));
    await act(async () => emit(identity, { event: 'SIGNED_IN' }));
    expect(result.current.user).toEqual(profile);
  });

  it('signs out on a cross-tab message without echoing it', async () => {
    const { result, logoutElsewhere } = await signedIn();
    await act(logoutElsewhere);
    expect(result.current.isAuthenticated).toBe(false);
    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(auth.broadcastLogout).not.toHaveBeenCalled();
  });

  it('handles concurrent session-expired events just once even when remote sign-out fails', async () => {
    vi.useFakeTimers();
    const { result } = await signedIn();
    auth.signOut.mockRejectedValueOnce(new Error('expired'));
    await act(async () => {
      window.dispatchEvent(new Event(AUTH_SESSION_EXPIRED_EVENT));
      window.dispatchEvent(new Event(AUTH_SESSION_EXPIRED_EVENT));
    });
    expect(result.current.user).toBeNull();
    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(auth.broadcastLogout).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('expired'),
      expect.objectContaining({ id: 'session-expired' }),
    );
  });
});
