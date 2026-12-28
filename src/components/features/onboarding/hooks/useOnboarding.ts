/**
 * useOnboarding Hook (v3 — simplified)
 *
 * Manages the 5-step onboarding application flow.
 *
 * Previous versions had 6 save layers (debounce, sessionStorage, sendBeacon,
 * keepalive fetch, visibility change, blur) that created race conditions
 * causing data loss on steps 2-4. This rewrite strips it to the essentials:
 *
 *   1. Load from server on mount (always authoritative)
 *   2. Debounced server save on every field change (2s)
 *   3. Immediate server save on step navigation (awaited)
 *   4. Immediate server save on submission
 *
 * No sessionStorage. No fire-and-forget. No sendBeacon. No stale closures.
 * If the save fails, the user sees an error status.
 *
 * §6 — All server state via API layer, no direct KV access
 * §3.1 — Hooks are the only consumers of the API layer
 * §7 — No business logic here; what each page needs is in
 *      shared/client-application/steps.ts, which the server asks too
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../../../auth/AuthContext';
import { logger } from '../../../../utils/logger';
import { answerList } from '../../../../shared/client-profile';
import { applicationStepErrors, firstOpenStep } from '../../../../shared/client-application/steps';
import {
  getApplication,
  saveApplicationProgress,
  submitApplication,
} from '../../../../utils/services/applicationService';
import { api } from '../../../../utils/api/client';
import { projectId } from '../../../../utils/supabase/info';
import { ApplicationData } from '../types';
import { INITIAL_DATA } from '../constants';

export type OnboardingMode = 'client' | 'admin';

interface UseOnboardingOptions {
  mode?: OnboardingMode;
  targetUserId?: string;
  adminUserId?: string;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const DEBOUNCE_MS = 2000;
const SAVE_URL = `https://${projectId}.supabase.co/functions/v1/make-server-91ed8379/applications/save-progress`;

export function useOnboarding(options: UseOnboardingOptions = {}) {
  const { mode = 'client', targetUserId } = options;
  const { user, completeApplication } = useAuth();

  const effectiveUserId = mode === 'admin' ? targetUserId : user?.id;

  const [currentStep, setCurrentStep] = useState(1);
  const [data, setData] = useState<ApplicationData>({ ...INITIAL_DATA });
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  // Loading an existing application failed (network / server error — not
  // "no application yet"). Nothing is saved while this is set, so an empty
  // form can never overwrite the saved application.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const totalSteps = 5;

  // Refs for debounce and dedup
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedSnapshotRef = useRef<string>('');
  const isSavingRef = useRef(false);
  /** A save was asked for while another was on its way. */
  const saveAgainRef = useRef(false);
  const dataRef = useRef(data);
  const stepRef = useRef(currentStep);
  const userIdRef = useRef(effectiveUserId);
  // Stable userId that never clears — survives logout transitions
  const stableUserIdRef = useRef(effectiveUserId);
  const isInitialLoadRef = useRef(true);
  const loadErrorRef = useRef<string | null>(null);
  // The user and attempt the last load ran for (a retry bumps the attempt).
  const loadedForRef = useRef<string | null>(null);
  // Cached session JWT for the synchronous beforeunload keepalive save —
  // /applications routes require a real session token (SECURITY-AUDIT C-8)
  // and beforeunload cannot await a token fetch. Refreshed on every save.
  const accessTokenRef = useRef<string | null>(null);

  // Keep refs in sync
  dataRef.current = data;
  stepRef.current = currentStep;
  userIdRef.current = effectiveUserId;
  isInitialLoadRef.current = isInitialLoad;
  loadErrorRef.current = loadError;
  if (effectiveUserId) {
    stableUserIdRef.current = effectiveUserId;
  }

  // ── Core save function ────────────────────────────────────────────────────
  const saveToServer = useCallback(async (forceUserId?: string): Promise<boolean> => {
    const userId = forceUserId || stableUserIdRef.current;
    if (!userId || isInitialLoadRef.current || loadErrorRef.current) return false;
    if (isSavingRef.current) {
      saveAgainRef.current = true;
      return false;
    }

    isSavingRef.current = true;
    try {
      do {
        saveAgainRef.current = false;
        const dataToSave = { ...dataRef.current, currentStep: stepRef.current };
        const serialised = JSON.stringify(dataToSave);

        // Dedup: don't re-save identical data
        if (serialised === lastSavedSnapshotRef.current) break;
        setSaveStatus('saving');

        // Keep the cached token fresh for the beforeunload keepalive save
        // (fire-and-forget — the main save path resolves its own token).
        api
          .getAccessToken()
          .then((token) => {
            accessTokenRef.current = token;
          })
          .catch(() => {});

        logger.debug('[useOnboarding] Saving progress', { step: stepRef.current });
        const result = await saveApplicationProgress(userId, dataToSave);
        if (!result.success) {
          throw new Error(result.error || 'Save failed');
        }
        lastSavedSnapshotRef.current = serialised;
        setSaveStatus('saved');
        setLastSavedAt(new Date());
        logger.debug('[useOnboarding] Save successful');
      } while (saveAgainRef.current);
      return true;
    } catch (err) {
      console.error('[useOnboarding] Save FAILED:', err);
      setSaveStatus('error');
      return false;
    } finally {
      isSavingRef.current = false;
    }
  }, []);

  // ── Load from server on mount ─────────────────────────────────────────────
  useEffect(() => {
    if (!effectiveUserId) {
      setIsInitialLoad(false);
      return;
    }

    // Prevent duplicate loads on re-mount with the same user (a retry differs)
    const loadKey = `${effectiveUserId}:${reloadKey}`;
    if (loadedForRef.current === loadKey) return;
    loadedForRef.current = loadKey;

    let cancelled = false;

    const loadData = async () => {
      setIsInitialLoad(true);
      isInitialLoadRef.current = true;
      setLoadError(null);
      logger.debug('[useOnboarding] Loading application for user', { userId: effectiveUserId });

      try {
        const existingApp = await getApplication(effectiveUserId);

        if (cancelled) return;

        // The service answers success with data null when there is no
        // application yet; success false means the load itself failed.
        if (!existingApp.success) {
          logger.error('[useOnboarding] Load FAILED', { error: existingApp.error });
          loadErrorRef.current = existingApp.error || 'Could not load the application';
          setLoadError(loadErrorRef.current);
          return;
        }

        if (existingApp.success && existingApp.data) {
          const appData = existingApp.data;
          setApplicationId((appData.id as string) || null);

          const serverData = appData.application_data as Partial<ApplicationData> | null;

          if (serverData && Object.keys(serverData).length > 0) {
            // An imported client's products are one text, and the form lists them.
            const merged = {
              ...INITIAL_DATA,
              ...serverData,
              accountReasons: answerList(serverData.accountReasons),
              existingProducts: answerList(serverData.existingProducts),
            };

            // Go on where the last visit ended, but never past a page that
            // still needs an answer. Signing up stores a name, an address and
            // a number: that is not two finished pages.
            const openStep = firstOpenStep(merged);
            const serverStep = Math.min(Number(serverData.currentStep) || openStep, openStep);
            logger.debug('[useOnboarding] Restored data from server', {
              serverStep,
              fieldsWithData: Object.entries(merged).filter(
                ([, v]) => v && v !== '' && !(Array.isArray(v) && v.length === 0),
              ).length,
            });

            setData(merged);
            setCurrentStep(serverStep);
            // Seed snapshot to prevent immediate re-save
            lastSavedSnapshotRef.current = JSON.stringify({ ...merged, currentStep: serverStep });
          } else {
            logger.debug('[useOnboarding] No application data on server, starting fresh');
            prefillFromUser();
          }
        } else {
          logger.debug('[useOnboarding] No application found on server, starting fresh');
          prefillFromUser();
        }
      } catch (error) {
        console.error('[useOnboarding] Load FAILED:', error);
        if (!cancelled) {
          loadErrorRef.current =
            error instanceof Error ? error.message : 'Could not load the application';
          setLoadError(loadErrorRef.current);
        }
      } finally {
        if (!cancelled) {
          setIsInitialLoad(false);
        }
      }
    };

    const prefillFromUser = () => {
      if (mode !== 'client' || !user) return;
      setData((prev) => ({
        ...prev,
        firstName: user.firstName || prev.firstName,
        lastName: user.lastName || prev.lastName,
        emailAddress: user.email || prev.emailAddress,
      }));
    };

    loadData();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveUserId, reloadKey]); // Re-run when the user changes or on retry

  /** Try loading the saved application again after a failure. */
  const retryLoad = useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  // ── Debounced save on data changes ────────────────────────────────────────
  useEffect(() => {
    if (isInitialLoad || loadError || !effectiveUserId) return;

    // Re-arm the unload-save token on every edit: getAccessToken() proactively
    // refreshes near-expiry tokens, so even after a long idle period the
    // cached JWT is fresh before the user can close the tab (covers the
    // edit-then-close-within-2s window where the debounced save never fires).
    api
      .getAccessToken()
      .then((token) => {
        accessTokenRef.current = token;
      })
      .catch(() => {});

    // Clear any existing timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      saveToServer();
    }, DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [data, currentStep, effectiveUserId, isInitialLoad, loadError, saveToServer]);

  // ── Save before unmount / page unload ─────────────────────────────────────
  useEffect(() => {
    // Prime the cached token so the unload save can authenticate even if no
    // debounced save has run yet this session.
    api
      .getAccessToken()
      .then((token) => {
        accessTokenRef.current = token;
      })
      .catch(() => {});

    const handleBeforeUnload = () => {
      const uid = stableUserIdRef.current;
      if (!uid || isInitialLoadRef.current || loadErrorRef.current) return;
      const token = accessTokenRef.current;
      if (!token) return; // can't authenticate — debounced saves have the data
      const dataToSave = { ...dataRef.current, currentStep: stepRef.current };
      const serialised = JSON.stringify(dataToSave);
      if (serialised === lastSavedSnapshotRef.current) return;

      // Best-effort save with keepalive
      try {
        fetch(SAVE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ userId: uid, applicationData: dataToSave }),
          keepalive: true,
        }).catch(() => {});
      } catch {
        /* best effort */
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      // On unmount: flush pending debounce
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      // Fire one last save
      handleBeforeUnload();
    };
  }, []);

  // ── Field update ──────────────────────────────────────────────────────────
  const updateData = useCallback(
    (field: keyof ApplicationData, value: ApplicationData[keyof ApplicationData]) => {
      setData((prev) => ({ ...prev, [field]: value }));
      setValidationErrors([]);
    },
    [],
  );

  // ── Step navigation ───────────────────────────────────────────────────────
  const goToNextStep = async () => {
    const errors = applicationStepErrors(currentStep, data);
    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }

    if (currentStep < totalSteps) {
      const nextStep = currentStep + 1;

      // Cancel pending debounce — we're doing an immediate save
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      // Update step ref BEFORE saving so the save captures the new step
      stepRef.current = nextStep;
      setCurrentStep(nextStep);
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // Immediate save (awaited)
      await saveToServer();
    }
  };

  const goToPreviousStep = async () => {
    if (currentStep > 1) {
      const prevStep = currentStep - 1;

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      stepRef.current = prevStep;
      setCurrentStep(prevStep);
      setValidationErrors([]);
      window.scrollTo({ top: 0, behavior: 'smooth' });

      await saveToServer();
    }
  };

  // ── Submission ────────────────────────────────────────────────────────────
  const submit = async () => {
    if (loadErrorRef.current) return { success: false, error: loadErrorRef.current };
    const errors = applicationStepErrors(currentStep, data);
    if (errors.length > 0) {
      setValidationErrors(errors);
      return { success: false };
    }

    // The answers go along with the submission, so no save has to follow it.
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    setIsLoading(true);
    try {
      const uid = stableUserIdRef.current;
      if (!uid) throw new Error('No user found');

      const result = await submitApplication({ userId: uid, applicationData: data });
      if (!result.success) throw new Error(result.error || 'Submission failed');
      lastSavedSnapshotRef.current = JSON.stringify({
        ...dataRef.current,
        currentStep: stepRef.current,
      });

      if (mode === 'client') {
        await completeApplication({ accountStatus: 'submitted_for_review' });
      }

      return { success: true };
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Submission failed';
      setValidationErrors([errorMessage]);
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  };

  // ── Manual save ───────────────────────────────────────────────────────────
  const saveNow = useCallback(async () => {
    await saveToServer();
  }, [saveToServer]);

  return {
    currentStep,
    totalSteps,
    data,
    isLoading,
    isInitialLoad,
    loadError,
    retryLoad,
    validationErrors,
    applicationId,
    mode,
    saveStatus,
    lastSavedAt,
    updateData,
    goToNextStep,
    goToPreviousStep,
    submit,
    saveNow,
    progress: (currentStep / totalSteps) * 100,
  };
}
