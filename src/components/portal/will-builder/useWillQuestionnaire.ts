/**
 * The questionnaire's state: the working copy, what is still unanswered, and
 * keeping it on the server between sittings.
 *
 * It opens with what was kept. A person who has kept nothing starts from
 * the answers they gave on this device before they signed in, if there are
 * any (`visitorWill`), and those are saved to their account at once and then
 * forgotten on the device. Otherwise they start from their profile
 * (`prefillFromProfile`), and nothing is kept until they change an answer.
 * After that every change is saved a moment later, one save at a time, and
 * the last one is sent when the page is left: in the app, when the screen
 * unmounts; out of it (a reload, a closed tab, another site), when the
 * browser hides the page, which React does not see.
 *
 * A person who has answers kept and also answers on this device keeps the
 * kept ones; the others are set aside, for them to use or forget.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  readQuestionnaire,
  type QuestionnaireReading,
} from '../../../shared/wills/questionnaire/reading';
import {
  emptyWorking,
  readWorking,
  type WillWorking,
} from '../../../shared/wills/questionnaire/working';
import { api } from '../../../utils/api/client';
import { prefillFromProfile, type ProfileForWill } from '../../../utils/wills/prefillFromProfile';
import { forgetVisitorWill, loadVisitorWill } from '../../../utils/wills/visitorWill';
import { willsApi, WillsApiError } from '../../../utils/wills/willsApi';

/** How long after the last change the questionnaire is saved. */
export const SAVE_AFTER_MS = 1200;

export type QuestionnairePhase = 'loading' | 'ready' | 'unavailable' | 'failed';
export type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/**
 * What became of answers given on this device before signing in: none
 * there, brought over into the questionnaire, or set aside because the
 * person already had answers kept.
 */
export type VisitorAnswers = 'none' | 'brought' | 'set_aside';

export interface WillQuestionnaire {
  phase: QuestionnairePhase;
  working: WillWorking;
  reading: QuestionnaireReading;
  /** Answers were filled in from the profile and the person has changed none yet. */
  fromProfile: boolean;
  visitorAnswers: VisitorAnswers;
  /** Puts the answers set aside in place of the kept ones. */
  takeVisitorAnswers: () => void;
  /** Forgets the answers set aside, keeping the kept ones. */
  dropVisitorAnswers: () => void;
  saveState: SaveState;
  update: (change: (working: WillWorking) => WillWorking) => void;
  /** Sends what has not been saved yet. Resolves to whether it is now kept. */
  saveNow: () => Promise<boolean>;
  /** Forgets every answer, here and on the server, and starts from the profile. */
  startAgain: () => Promise<void>;
  /** Opens the questionnaire again after it failed to load. */
  reload: () => void;
}

/** Today's date in South Africa, where the will is made, as YYYY-MM-DD. */
export function saToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

async function loadProfile(userId: string): Promise<ProfileForWill | null> {
  try {
    const key = encodeURIComponent(`user_profile:${userId}:personal_info`);
    const response = await api.get<{ data?: ProfileForWill }>(`/profile/personal-info?key=${key}`);
    return response?.data ?? null;
  } catch {
    // A profile that cannot be read costs the person some typing, no more.
    return null;
  }
}

export function useWillQuestionnaire(userId: string | undefined): WillQuestionnaire {
  const [phase, setPhase] = useState<QuestionnairePhase>('loading');
  const [working, setWorking] = useState<WillWorking>(emptyWorking);
  const [fromProfile, setFromProfile] = useState(false);
  const [visitorAnswers, setVisitorAnswers] = useState<VisitorAnswers>('none');
  const setAside = useRef<WillWorking | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [attempt, setAttempt] = useState(0);

  // What the saving below reads: the latest working copy, whether it differs
  // from what the server holds, and the one request (a save, or forgetting
  // the answers) that may be in flight.
  const latest = useRef(working);
  const unsaved = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Set while starting again, when the old answers must not be sent. */
  const discarding = useRef(false);
  /** Set while the device's answers are in the working copy but not yet saved. */
  const fromDevice = useRef(false);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setPhase('loading');
    (async () => {
      try {
        const kept = await willsApi.savedAnswers();
        const onDevice = loadVisitorWill();
        const bring = !kept.answers && onDevice !== null;
        const start = kept.answers
          ? readWorking(kept.answers)
          : (onDevice ?? prefillFromProfile(await loadProfile(userId)));
        if (cancelled) return;
        latest.current = start;
        // Answers brought from the device are not on the account yet.
        unsaved.current = bring;
        fromDevice.current = bring;
        setAside.current = kept.answers ? onDevice : null;
        setWorking(start);
        setFromProfile(!kept.answers && !bring);
        setVisitorAnswers(bring ? 'brought' : setAside.current ? 'set_aside' : 'none');
        setSaveState(kept.answers ? 'saved' : 'idle');
        setPhase('ready');
      } catch (error: unknown) {
        if (cancelled) return;
        const off = error instanceof WillsApiError && error.code === 'WILL_BUILDER_OFF';
        setPhase(off ? 'unavailable' : 'failed');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, attempt]);

  /** Makes `job` the one request in flight until it settles. */
  const track = (job: Promise<boolean>): Promise<boolean> => {
    const tracked = job.finally(() => {
      if (inFlight.current === tracked) inFlight.current = null;
    });
    inFlight.current = tracked;
    return tracked;
  };

  /**
   * Sends what has not been saved yet. `keepalive` is for a page that may be
   * going away: the request is started in the caller's turn and outlives the
   * page (see `willsApi.saveAnswers`).
   */
  const flush = useCallback(async (keepalive: boolean): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    // One request at a time. Another caller may start one while this one
    // waits, so wait until none is out, then send what changed since. With
    // none out there is no wait, so a keepalive save starts at once.
    while (inFlight.current) await inFlight.current;
    if (!unsaved.current) return true;

    unsaved.current = false;
    setSaveState('saving');
    // Whether this save carries the answers from the device. They may be
    // taken while an earlier save is out, and that one does not carry them.
    const carriesDevice = fromDevice.current;
    return track(
      willsApi
        .saveAnswers(latest.current, { keepalive })
        .then(() => {
          if (!unsaved.current) setSaveState('saved');
          // On the account now, so no longer kept on the device.
          if (carriesDevice && fromDevice.current) {
            fromDevice.current = false;
            forgetVisitorWill();
          }
          return true;
        })
        .catch(() => {
          if (!discarding.current) unsaved.current = true;
          setSaveState('failed');
          return false;
        }),
    );
  }, []);

  const saveNow = useCallback(() => flush(false), [flush]);

  const update = useCallback(
    (change: (working: WillWorking) => WillWorking) => {
      const next = change(latest.current);
      if (next === latest.current) return;
      latest.current = next;
      unsaved.current = true;
      setWorking(next);
      setFromProfile(false);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveNow(), SAVE_AFTER_MS);
    },
    [saveNow],
  );

  // Answers brought from the device are saved to the account at once.
  useEffect(() => {
    if (phase === 'ready' && fromDevice.current) void saveNow();
  }, [phase, saveNow]);

  const takeVisitorAnswers = useCallback(() => {
    const aside = setAside.current;
    if (!aside) return;
    setAside.current = null;
    setVisitorAnswers('brought');
    fromDevice.current = true;
    update(() => aside);
  }, [update]);

  const dropVisitorAnswers = useCallback(() => {
    setAside.current = null;
    setVisitorAnswers('none');
    forgetVisitorWill();
  }, []);

  const startAgain = useCallback(async () => {
    if (!userId) return;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    // The old answers are discarded from here on: neither a failed save nor
    // leaving the page may send them again.
    discarding.current = true;
    unsaved.current = false;
    try {
      while (inFlight.current) await inFlight.current;
      // The forgetting goes through the same line as the saves, so a save
      // asked for meanwhile is sent after it, never before.
      const forgetting = willsApi.saveAnswers(null);
      void track(
        forgetting.then(
          () => true,
          () => false,
        ),
      );
      try {
        await forgetting;
      } catch (error) {
        // Still on the server and still on the screen: keep them in step.
        unsaved.current = true;
        throw error;
      }
    } finally {
      discarding.current = false;
    }
    // Every answer is forgotten, those on the device too.
    fromDevice.current = false;
    setAside.current = null;
    forgetVisitorWill();
    setVisitorAnswers('none');
    const start = prefillFromProfile(await loadProfile(userId));
    latest.current = start;
    unsaved.current = false;
    setWorking(start);
    setFromProfile(true);
    setSaveState('idle');
  }, [userId]);

  const reload = useCallback(() => setAttempt((count) => count + 1), []);

  // Leaving the page sends what the timer had not sent yet.
  useEffect(
    () => () => {
      if (unsaved.current) void saveNow();
    },
    [saveNow],
  );

  // A reload, a closed tab or another site does not unmount React, so the
  // timer's save would be lost with the page. The browser says first: the
  // page is hidden (`visibilitychange`), and on the way out `pagehide`, which
  // also covers browsers that skip the former. A tab put in the background
  // is saved the same way, since it may never be brought back.
  useEffect(() => {
    const leaving = () => {
      if (unsaved.current) void flush(true);
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') leaving();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', leaving);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leaving);
    };
  }, [flush]);

  const today = saToday();
  const reading = useMemo(() => readQuestionnaire(working, today), [working, today]);

  return {
    phase,
    working,
    reading,
    fromProfile,
    visitorAnswers,
    takeVisitorAnswers,
    dropVisitorAnswers,
    saveState,
    update,
    saveNow,
    startAgain,
    reload,
  };
}
