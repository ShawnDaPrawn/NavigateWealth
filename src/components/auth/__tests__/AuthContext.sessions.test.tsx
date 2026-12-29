import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import type { AppUser, AuthCallback, AuthUser } from '@/utils/auth/types';
import { ProfileAccessError } from '@/utils/auth/profileService';
import { ACCOUNT_REFUSED_EVENT, AUTH_SESSION_EXPIRED_EVENT } from '@/utils/api/client';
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
  answerInUse: vi.fn(),
  stopAnswering: vi.fn(),
  inUseElsewhere: vi.fn(),
}));

vi.mock('@/utils/auth', () => ({
  getSupabaseClient: () => ({ auth: { getSession: auth.getSession } }),
  signOut: auth.signOut,
  onAuthStateChange: auth.onAuthStateChange,
}));
vi.mock('@/utils/auth/sessionSync', () => ({
  onLogoutBroadcast: auth.onLogoutBroadcast,
  broadcastLogout: auth.broadcastLogout,
  answerInUse: auth.answerInUse,
  inUseElsewhere: auth.inUseElsewhere,
}));
vi.mock('@/utils/auth/profileService', async (original) => ({
  ...(await original<typeof import('@/utils/auth/profileService')>()),
  loadUserProfile: auth.loadUserProfile,
  updateUserProfile: auth.updateUserProfile,
}));
vi.mock('@/utils/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('@/utils/api/client', () => ({
  AUTH_SESSION_EXPIRED_EVENT: 'expired-session',
  ACCOUNT_REFUSED_EVENT: 'account-refused',
}));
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
/** A sign-out that nobody asked for leaves the person's other devices alone. */
const ONLY_HERE = { onlyHere: true };

function mount() {
  const hook = renderHook(useAuth, { wrapper: AuthProvider });
  const emit: AuthCallback = auth.onAuthStateChange.mock.calls[0][0];
  const logoutElsewhere: () => Promise<void> = auth.onLogoutBroadcast.mock.calls[0][0];
  return { ...hook, emit, logoutElsewhere };
}

/** The access token of a session that began with a password, or with an emailed link. */
const tokenOf = (method: 'password' | 'otp') =>
  `h.${btoa(JSON.stringify({ sub: identity.id, amr: [{ method, timestamp: 1 }] }))}.s`;

const refused = (code: string) =>
  act(async () => {
    window.dispatchEvent(new CustomEvent(ACCOUNT_REFUSED_EVENT, { detail: code }));
  });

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
  auth.answerInUse.mockReturnValue(auth.stopAnswering);
  auth.inUseElsewhere.mockResolvedValue(false);
  auth.signOut.mockResolvedValue(undefined);
  auth.loadUserProfile.mockResolvedValue(profile);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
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
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith(ONLY_HERE);
    await act(async () => emit(identity, { event: 'SIGNED_IN' }));
    expect(result.current.user).toEqual(profile);
  });

  it('leaves the session to another tab that is at work, and lets nobody in here', async () => {
    auth.loadUserProfile.mockRejectedValueOnce(
      new ProfileAccessError('Verify', 'TWO_FACTOR_REQUIRED', 403),
    );
    auth.inUseElsewhere.mockResolvedValueOnce(true);
    const { result, emit } = mount();
    await act(async () => emit(identity, { event: 'INITIAL_SESSION' }));
    expect(result.current).toMatchObject({ isLoading: false, isAuthenticated: false, user: null });
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(auth.answerInUse).not.toHaveBeenCalled();

    // Signed in again here: from now on this tab is one that is at work.
    await act(async () => emit(identity, { event: 'SIGNED_IN' }));
    expect(result.current.user).toEqual(profile);
    expect(auth.answerInUse).toHaveBeenCalledOnce();
    await act(async () => result.current.logout());
    expect(auth.stopAnswering).toHaveBeenCalledOnce();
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

describe('the functions that the context hands out', () => {
  // A page that asks once for each function it is given asked without end when
  // every answer brought a new one.
  it('stay the same after every answer, and work with the newest one', async () => {
    const { result } = await signedIn();
    const { refreshUser, updateUser, completeApplication, logout } = result.current;
    auth.loadUserProfile.mockResolvedValueOnce({ ...profile, firstName: 'Sam' });
    await act(async () => refreshUser());
    expect(result.current.user?.firstName).toBe('Sam');
    expect(result.current.refreshUser).toBe(refreshUser);
    expect(result.current.updateUser).toBe(updateUser);
    expect(result.current.completeApplication).toBe(completeApplication);
    expect(result.current.logout).toBe(logout);

    await act(async () => updateUser({ lastName: 'Lee' }));
    expect(result.current.user).toMatchObject({ firstName: 'Sam', lastName: 'Lee' });
  });

  it('do nothing while nobody is signed in', async () => {
    const { result } = mount();
    await act(async () => result.current.refreshUser());
    await act(async () => result.current.completeApplication());
    expect(auth.loadUserProfile).not.toHaveBeenCalled();
    expect(auth.updateUserProfile).not.toHaveBeenCalled();
  });

  it('show the data of one person never to the next', async () => {
    const { result, emit } = await signedIn();
    const late = Promise.withResolvers<AppUser>();
    auth.loadUserProfile.mockReturnValueOnce(late.promise);
    const refresh = result.current.refreshUser();
    await act(async () => emit(null, { event: 'SIGNED_OUT' }));
    const next = { ...profile, id: 'next-client', email: 'next@example.test' };
    auth.loadUserProfile.mockResolvedValueOnce(next);
    await act(async () =>
      emit({ ...identity, id: next.id, email: next.email }, { event: 'SIGNED_IN' }),
    );
    await act(async () => {
      late.resolve(profile);
      await refresh;
    });
    expect(result.current.user).toEqual(next);
  });
});

describe('account changes', () => {
  it('leaves somebody signed out whose change fails afterwards', async () => {
    const save = Promise.withResolvers<void>();
    auth.updateUserProfile.mockReturnValueOnce(save.promise);
    const { result } = await signedIn();
    const update = result.current.updateUser({ firstName: 'Jamie' });
    const failed = expect(update).rejects.toThrow('offline');
    await act(async () => result.current.logout());
    await act(async () => {
      save.reject(new Error('offline'));
      await failed;
    });
    expect(result.current.user).toBeNull();
  });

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
  it('signs out every device for a person who asks for it, and one for a device left idle', async () => {
    const { result, emit } = await signedIn();
    // A button may hand its click along: that is no answer to `onlyHere`.
    const press = result.current.logout as (click: unknown) => Promise<void>;
    await act(async () => press(new MouseEvent('click')));
    expect(auth.signOut).toHaveBeenLastCalledWith({ onlyHere: false });

    await act(async () => emit(null, { event: 'SIGNED_OUT' }));
    await act(async () => emit(identity, { event: 'SIGNED_IN' }));
    await act(async () => result.current.logout(ONLY_HERE));
    expect(auth.signOut).toHaveBeenLastCalledWith(ONLY_HERE);
    expect(auth.signOut).toHaveBeenCalledTimes(2);
  });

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
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith(ONLY_HERE);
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
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith(ONLY_HERE);
    expect(auth.broadcastLogout).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('expired'),
      expect.objectContaining({ id: 'session-expired' }),
    );
  });
});

describe('an account that the server refuses', () => {
  const ENDED = [
    ['ACCOUNT_SUSPENDED', /has been suspended/],
    ['ACCOUNT_DELETED', /has been closed/],
  ] as const;

  it.each(ENDED)('is not let in, and is told why (%s)', async (code, words) => {
    auth.loadUserProfile.mockRejectedValueOnce(new ProfileAccessError('No', code, 403));
    const { result, emit } = mount();
    await act(async () => emit(identity, { event: 'INITIAL_SESSION' }));
    expect(result.current).toMatchObject({ user: null, isLoading: false });
    expect(result.current.endedBecause).toMatch(words);
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith(ONLY_HERE);
    expect(auth.inUseElsewhere).not.toHaveBeenCalled();

    // The reason goes with the next person who signs in here.
    await act(async () => emit(identity, { event: 'SIGNED_IN' }));
    expect(result.current).toMatchObject({ user: profile, endedBecause: undefined });
  });

  it.each(ENDED)('is signed out of an open page once, and told why (%s)', async (code, words) => {
    const { result } = await signedIn();
    await refused(code);
    await refused(code);
    expect(result.current.user).toBeNull();
    expect(result.current.endedBecause).toMatch(words);
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith(ONLY_HERE);
    expect(auth.broadcastLogout).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('stays on the open page when only the code is due again', async () => {
    const { result } = await signedIn();
    await refused('TWO_FACTOR_REQUIRED');
    expect(result.current).toMatchObject({ user: profile, endedBecause: undefined });
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

describe('an emailed link, with the second step on', () => {
  const due = () => new ProfileAccessError('Verify', 'TWO_FACTOR_REQUIRED', 403);
  const arrive = async (path: string, method: 'password' | 'otp') => {
    window.history.replaceState(null, '', path);
    const hook = mount();
    await act(async () =>
      hook.emit(identity, { event: 'SIGNED_IN', accessToken: tokenOf(method) }),
    );
    return hook;
  };

  it.each(['/reset-password', '/auth/callback?type=invite', '/reset-password/'])(
    'keeps its session on %s, so that a password can be chosen, and lets nobody in',
    async (path) => {
      auth.loadUserProfile.mockRejectedValue(due());
      const { result, emit } = await arrive(path, 'otp');
      expect(result.current).toMatchObject({ user: null, passwordOnly: true, isLoading: false });
      // The new password brings a new token. It opens no more than the first.
      await act(async () =>
        emit(identity, { event: 'TOKEN_REFRESHED', accessToken: tokenOf('otp') }),
      );
      expect(result.current).toMatchObject({ user: null, passwordOnly: true });
      expect(auth.signOut).not.toHaveBeenCalled();

      await act(async () => result.current.logout());
      expect(auth.signOut).toHaveBeenCalledOnce();
      expect(result.current.passwordOnly).toBe(false);
    },
  );

  it.each([
    ['a page of the app', '/dashboard', 'otp'],
    ['a session that began with a password', '/reset-password', 'password'],
  ] as const)('makes no exception for %s', async (_what, path, method) => {
    auth.loadUserProfile.mockRejectedValue(due());
    const { result } = await arrive(path, method);
    expect(result.current).toMatchObject({ user: null, passwordOnly: false });
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith(ONLY_HERE);
  });

  it('forgets the link once its session has ended', async () => {
    auth.loadUserProfile.mockRejectedValue(due());
    const { result, emit } = await arrive('/reset-password', 'otp');
    await act(async () => emit(null, { event: 'SIGNED_OUT' }));
    expect(result.current.passwordOnly).toBe(false);
  });
});
