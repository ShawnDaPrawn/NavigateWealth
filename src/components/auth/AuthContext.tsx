/* eslint-disable react-refresh/only-export-components */
// Authentication Context - Global auth state management

import React, {
  createContext,
  useCallback,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from 'react';
import {
  AppUser,
  signOut as authSignOut,
  onAuthStateChange,
  getSupabaseClient,
} from '../../utils/auth';
import { logger } from '../../utils/logger';
import {
  buildAppUserFromAuthSessionFallback,
  loadUserProfile,
  ProfileAccessError,
  updateUserProfile,
} from '../../utils/auth/profileService';
import type { AuthUser } from '../../utils/auth/types';
import type { User as SupabaseSessionUser } from '@supabase/supabase-js';
import {
  answerInUse,
  broadcastLogout,
  inUseElsewhere,
  onLogoutBroadcast,
} from '../../utils/auth/sessionSync';
import { ACCOUNT_REFUSED_EVENT, AUTH_SESSION_EXPIRED_EVENT } from '../../utils/api/client';
import { accountEnded } from '../../utils/auth/accountRefused';
import { beganByEmail, isPasswordPage } from '../../utils/auth/emailedLink';
import { forgetPushDeviceOnSignOut } from '../../utils/push/pushSignOut';
import { toast } from 'sonner';

// Context Type Definition
interface AuthContextType {
  user: AppUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  updateUser: (userData: Partial<AppUser>) => Promise<void>;
  completeApplication: (data?: { accountStatus?: string }) => Promise<void>;
  /** `onlyHere`: nobody asked for it, so other devices stay signed in. */
  logout: (options?: { onlyHere?: boolean }) => Promise<void>;
  refreshUser: () => Promise<void>;
  /** Why the account cannot be used any more, in words for the login page. */
  endedBecause?: string;
  /** Somebody came by an emailed link and may only choose a password with it. */
  passwordOnly?: boolean;
}

// WORKAROUND: Persist context reference across HMR module re-evaluations.
// In Figma Make's environment, HMR re-evaluates this module, creating a new
// createContext() reference. Components still mounted with the old reference
// can't find the new provider (React matches contexts by object identity).
// Storing the context on globalThis ensures the same object is reused.
// Proper fix: framework-level HMR boundary that preserves module-level state.
// Searchable tag: // WORKAROUND: HMR-stable-auth-context
const CONTEXT_GLOBAL_KEY = '__navigate_wealth_auth_context__';
const _global = globalThis as unknown as Record<string, unknown>;
if (!_global[CONTEXT_GLOBAL_KEY]) {
  _global[CONTEXT_GLOBAL_KEY] = createContext<AuthContextType | undefined>(undefined);
}
const AuthContext = _global[CONTEXT_GLOBAL_KEY] as React.Context<AuthContextType | undefined>;

/** Prevents infinite shell spin if KV profile never settles. Passing the session user into profile load bypasses a redundant getUser() during hydration. */
const PROFILE_HYDRATION_TIMEOUT_MS = 45_000;
const SESSION_USER_SNAPSHOT_MS = 5_000;

function promiseWithTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout>;
  return new Promise((resolve, reject) => {
    timeoutId = setTimeout(() => {
      reject(Object.assign(new Error(label), { name: 'TimeoutError' }));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timeoutId);
        resolve(value);
      },
      (err) => {
        clearTimeout(timeoutId);
        reject(err);
      },
    );
  });
}

async function getSessionUserSnapshotForFallback() {
  try {
    const supabase = getSupabaseClient();
    const { data } = await promiseWithTimeout(
      supabase.auth.getSession(),
      SESSION_USER_SNAPSHOT_MS,
      'session_snapshot_timeout',
    );
    return data.session?.user ?? null;
  } catch {
    return null;
  }
}

// Auth Provider Component
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [endedBecause, setEndedBecause] = useState<string>();
  const [passwordOnly, setPasswordOnly] = useState(false);
  // Guard flag: prevents refreshUser / onAuthStateChange from re-setting user after logout
  const logoutGuardRef = React.useRef(false);
  const currentAuthUserRef = React.useRef<string | null>(null);

  const profileLoadedForUserRef = React.useRef<string | null>(null);
  // The functions this context hands out work with the newest user from here and
  // stay the same for good. They used to be new after every answer, and a page
  // that asks once "per function" then asked without end.
  const latestUserRef = React.useRef<AppUser | null>(null);
  latestUserRef.current = user;
  /** One shared in-flight hydrate per user id — dedupes INITIAL_SESSION vs SIGNED_IN. */
  const profileHydrateInFlightRef = React.useRef<Map<string, Promise<void>>>(new Map());

  /** Refused at the door (TWO_FACTOR_REQUIRED, suspended, closed): sign this browser out. */
  const endRefusedSession = useCallback(() => {
    logoutGuardRef.current = true;
    profileLoadedForUserRef.current = null;
    profileHydrateInFlightRef.current.clear();
    setPasswordOnly(false);
    setUser(null);
    void authSignOut({ onlyHere: true })
      .catch((signOutError) => {
        console.error('Failed to clear a refused session', signOutError);
      })
      .finally(() => {
        logoutGuardRef.current = false;
      });
  }, []);

  // Supabase client emits INITIAL_SESSION (and SIGNED_IN) via onAuthStateChange;
  // parallel getSession() bootstrap was removed — it contended with auth and produced 30s timeouts.
  useEffect(() => {
    logger.info('Initializing auth state listener...');
    let cancelled = false;

    const finishLoading = () => {
      if (!cancelled) {
        setIsLoading(false);
      }
    };

    const resolveAuthSession = async (
      authUser: AuthUser | null,
      opts?: { supabaseUser?: SupabaseSessionUser; accessToken?: string },
    ) => {
      try {
        if (cancelled) return;
        currentAuthUserRef.current = authUser?.id || null;

        if (!authUser) {
          profileHydrateInFlightRef.current.clear();
          profileLoadedForUserRef.current = null;
          logger.info('No auth user');
          setPasswordOnly(false);
          setUser(null);
          logoutGuardRef.current = false;
          return;
        }

        if (logoutGuardRef.current) {
          logger.info('Auth event ignored — logout in progress');
          return;
        }

        if (profileLoadedForUserRef.current === authUser.id) {
          return;
        }

        let hydrate = profileHydrateInFlightRef.current.get(authUser.id);
        if (!hydrate) {
          hydrate = (async () => {
            try {
              logger.info('Auth user detected, loading profile...');
              let userData: AppUser;
              try {
                userData = await promiseWithTimeout(
                  loadUserProfile(authUser.id, authUser.email, opts?.supabaseUser, opts?.accessToken),
                  PROFILE_HYDRATION_TIMEOUT_MS,
                  'profile_hydration_timeout',
                );
              } catch (loadErr) {
                const ended =
                  loadErr instanceof ProfileAccessError ? accountEnded(loadErr.code) : undefined;
                const codeDue =
                  loadErr instanceof ProfileAccessError && loadErr.code === 'TWO_FACTOR_REQUIRED';
                if (ended || codeDue) {
                  setEndedBecause(ended);
                  if (isPasswordPage(window.location.pathname) && beganByEmail(opts?.accessToken)) {
                    // The page needs this session for the new password. It lets
                    // nobody in: whoever set one signs in with it afterwards.
                    setPasswordOnly(true);
                    setUser(null);
                    return;
                  }
                  if (codeDue && (await inUseElsewhere())) {
                    // That tab asks for the code itself (SecondStep), and what was
                    // typed in it must not be lost because a second one was opened.
                    setUser(null);
                    return;
                  }
                  logger.info('Pending 2FA session found without resumable challenge; signing out');
                  endRefusedSession();
                  return;
                }
                const timedOut =
                  loadErr instanceof Error &&
                  (loadErr.message === 'profile_hydration_timeout' || loadErr.name === 'TimeoutError');
                if (timedOut) {
                  console.warn('Profile hydration timed out; using session-metadata fallback');
                } else {
                  console.error('Profile load failed; using session-metadata fallback', loadErr);
                }
                const sessionUser = await getSessionUserSnapshotForFallback();
                userData = buildAppUserFromAuthSessionFallback(
                  authUser.id,
                  authUser.email,
                  sessionUser,
                );
              }

              if (cancelled || currentAuthUserRef.current !== authUser.id) {
                logger.info('Discarding stale profile load (auth state changed)');
                return;
              }

              profileLoadedForUserRef.current = authUser.id;
              setEndedBecause(undefined);
              setPasswordOnly(false);
              setUser(userData);
              logger.info('User loaded', { role: userData.role });
            } catch (error) {
              console.error('❌ Critical auth initialization error:', error);
              profileLoadedForUserRef.current = null;
              setUser(null);
            } finally {
              profileHydrateInFlightRef.current.delete(authUser.id);
            }
          })();
          profileHydrateInFlightRef.current.set(authUser.id, hydrate);
        }

        await hydrate;
      } finally {
        finishLoading();
      }
    };

    const subscription = onAuthStateChange(async (authUser, { event, supabaseUser, accessToken }) => {
      logger.info('Auth pipeline event', { event });
      await resolveAuthSession(
        authUser,
        supabaseUser || accessToken ? { supabaseUser, accessToken } : undefined,
      );
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [endRefusedSession]);

  const isSignedIn = user !== null;
  useEffect(() => (isSignedIn ? answerInUse() : undefined), [isSignedIn]);

  // Listen for logout events from other tabs
  useEffect(() => {
    logger.info('Setting up cross-tab session sync...');
    
    const unsubscribe = onLogoutBroadcast(async () => {
      logger.info('Logout broadcast received from another tab');
      
      // Sign out in this tab without broadcasting again (to prevent infinite loop)
      try {
        logoutGuardRef.current = true;
        profileLoadedForUserRef.current = null;
        profileHydrateInFlightRef.current.clear();
        await authSignOut({ onlyHere: true });
        setUser(null);
        logger.info('Synced logout from other tab');
      } catch (error) {
        console.error('❌ Error syncing logout:', error);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Listen for session-expired events from the API client.
  // When getAuthToken() detects the Supabase session is irrecoverably dead
  // (getSession + refreshSession both fail), it dispatches this event so we
  // can clear the stale user state and stop firing authenticated queries.
  useEffect(() => {
    const handleSessionExpired = () => {
      // Only act if we currently think the user is logged in
      if (!logoutGuardRef.current && user) {
        console.warn('⚠️ Session expired event received — clearing stale auth state');
        logoutGuardRef.current = true;
        profileLoadedForUserRef.current = null;
        profileHydrateInFlightRef.current.clear();
        setUser(null);

        // Notify the user with a toast
        toast.error('Your session has expired. Please sign in again to continue.', {
          duration: 5000,
          id: 'session-expired', // Prevent duplicate toasts
        });

        // Attempt a clean sign-out (non-blocking) to clear Supabase local storage
        authSignOut({ onlyHere: true }).catch(() => {}).finally(() => {
          broadcastLogout();
          logoutGuardRef.current = false;

          // Redirect to login after a brief delay so the toast is visible.
          // Uses window.location (full navigation) to clear any stale in-memory state.
          // Includes returnUrl so users return to their previous page after re-auth.
          setTimeout(() => {
            if (window.location.pathname !== '/login') {
              const currentPath = window.location.pathname + window.location.search;
              const returnUrl = encodeURIComponent(currentPath);
              window.location.href = `/login?returnUrl=${returnUrl}`;
            }
          }, 1500);
        });
      }
    };

    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => {
      window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, handleSessionExpired);
    };
  }, [user]);

  // The account was suspended or closed while the app stood open. Every part of
  // the page would fail for itself, and none of them could say why.
  useEffect(() => {
    const handleAccountRefused = (event: Event) => {
      const ended = accountEnded((event as CustomEvent<string>).detail);
      if (!ended || !user || logoutGuardRef.current) return;
      setEndedBecause(ended);
      endRefusedSession();
    };

    window.addEventListener(ACCOUNT_REFUSED_EVENT, handleAccountRefused);
    return () => {
      window.removeEventListener(ACCOUNT_REFUSED_EVENT, handleAccountRefused);
    };
  }, [user, endRefusedSession]);

  // Update user data (local state + database)
  const updateUser = useCallback(async (userData: Partial<AppUser>): Promise<void> => {
    const user = latestUserRef.current;
    if (!user) return;

    try {
      // Update local state immediately for better UX
      const updatedUser = { ...user, ...userData };
      setUser(updatedUser);
      
      logger.info('Updating user profile', {
        userId: user.id,
        updates: userData,
      });

      // Filter out undefined values to prevent overwriting existing KV data with undefined
      const cleanUpdates: Partial<Record<string, unknown>> = {};
      if (userData.role !== undefined) cleanUpdates.role = userData.role;
      if (userData.accountType !== undefined) cleanUpdates.accountType = userData.accountType;
      if (userData.accountStatus !== undefined) cleanUpdates.accountStatus = userData.accountStatus;
      if (userData.applicationStatus !== undefined) cleanUpdates.applicationStatus = userData.applicationStatus;
      if (userData.adviserAssigned !== undefined) cleanUpdates.adviserAssigned = userData.adviserAssigned;
      if (userData.firstName !== undefined) {
        cleanUpdates.firstName = userData.firstName;
        cleanUpdates.personalInformation = {
          firstName: userData.firstName,
          lastName: userData.lastName,
        };
      }
      if (userData.lastName !== undefined) {
        cleanUpdates.lastName = userData.lastName;
        cleanUpdates.personalInformation = {
          firstName: userData.firstName || user.firstName,
          lastName: userData.lastName,
        };
      }

      // Update database with only defined fields
      await updateUserProfile(user.id, cleanUpdates);

      logger.info('User updated successfully');
    } catch (error) {
      console.error('❌ Failed to update user:', error);
      // Revert local state on error, unless the person has signed out meanwhile
      setUser((now) => (now?.id === user.id ? user : now));
      throw error;
    }
  }, []);

  // Complete application (approve user or update status)
  const completeApplication = useCallback(
    async (data?: { accountStatus?: string }): Promise<void> => {
      await updateUser({
        accountStatus: (data?.accountStatus || 'approved') as AppUser['accountStatus'],
        adviserAssigned: !data?.accountStatus || data.accountStatus === 'approved',
      });
    },
    [updateUser],
  );

  // Logout user
  const logout = useCallback(async ({
    onlyHere = false,
  }: { onlyHere?: boolean } = {}): Promise<void> => {
    try {
      // Set guard BEFORE signOut to prevent any in-flight refreshUser calls
      // from re-setting the user after we clear it
      logoutGuardRef.current = true;
      profileLoadedForUserRef.current = null;
      profileHydrateInFlightRef.current.clear();
      setPasswordOnly(false);

      // Stop this browser receiving the signed-out person's notifications. It
      // needs the session, so it goes first; it never fails or long delays
      // the sign-out (docs/architecture/push-notifications.md).
      await forgetPushDeviceOnSignOut();

      await authSignOut({ onlyHere });
      logger.info('Logout successful on backend');
    } catch (error) {
      // Even on error (e.g. session already expired on backend), 
      // we MUST clear local state to prevent zombie authenticated sessions.
      console.error('❌ Backend logout error (proceeding with local logout):', error);
    } finally {
      setUser(null);
      logger.info('Local logout successful');
      broadcastLogout();
    }
  }, []);

  // Refresh user data from database
  const refreshUser = useCallback(async (): Promise<void> => {
    const user = latestUserRef.current;
    if (!user) return;
    // If logout is in progress, bail out to avoid re-setting the user
    if (logoutGuardRef.current) return;

    try {
      const userData = await loadUserProfile(user.id, user.email);
      // Double-check guard after the async gap — logout may have started while we
      // waited, or somebody else may have signed in.
      if (logoutGuardRef.current || latestUserRef.current?.id !== user.id) return;
      setUser(userData);
      logger.info('User data refreshed');
    } catch (error) {
      console.error('❌ Failed to refresh user:', error);
      throw error;
    }
  }, []);

  const contextValue: AuthContextType = {
    user,
    isAuthenticated: !!user,
    isLoading,
    updateUser,
    completeApplication,
    logout,
    refreshUser,
    endedBecause,
    passwordOnly,
  };

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

// Custom Hook to use Auth Context
// Returns a safe default during HMR context resets to prevent crash loops
const AUTH_DEFAULT: AuthContextType = {
  user: null,
  isAuthenticated: false,
  isLoading: false,
  updateUser: async () => {},
  completeApplication: async () => {},
  logout: async () => {},
  refreshUser: async () => {},
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  
  if (context === undefined) {
    // During HMR, the context reference may temporarily be stale.
    // Return a safe default instead of throwing to prevent crash loops.
    console.warn('⚠️ useAuth: AuthContext unavailable (likely HMR reset). Returning safe default.');
    return AUTH_DEFAULT;
  }
  
  return context;
}
