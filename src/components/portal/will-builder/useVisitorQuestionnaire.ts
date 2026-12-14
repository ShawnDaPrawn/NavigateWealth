/**
 * The questionnaire's state for a visitor who has not signed in: the same
 * working copy and reading as `useWillQuestionnaire`, kept on the visitor's
 * own device (`visitorWill`) instead of on the server.
 *
 * It opens only while the will builder is switched on (`GET /wills/status`).
 * Every change is kept at once; there is nothing to send. Signing in carries
 * the answers over: `useWillQuestionnaire` takes them from the device.
 *
 * `start` is what a visitor with nothing kept opens on, such as the name
 * they gave on the quote page.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { readQuestionnaire } from '../../../shared/wills/questionnaire/reading';
import { emptyWorking, type WillWorking } from '../../../shared/wills/questionnaire/working';
import {
  forgetVisitorWill,
  loadVisitorWill,
  saveVisitorWill,
} from '../../../utils/wills/visitorWill';
import { willsApi } from '../../../utils/wills/willsApi';
import {
  saToday,
  type QuestionnairePhase,
  type SaveState,
  type WillQuestionnaire,
} from './useWillQuestionnaire';

export function useVisitorQuestionnaire(start?: () => WillWorking): WillQuestionnaire {
  const [phase, setPhase] = useState<QuestionnairePhase>('loading');
  const [working, setWorking] = useState<WillWorking>(
    () => loadVisitorWill() ?? (start ? start() : emptyWorking()),
  );
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(working);

  useEffect(() => {
    let cancelled = false;
    setPhase('loading');
    willsApi
      .status()
      .then(({ enabled }) => {
        if (!cancelled) setPhase(enabled ? 'ready' : 'unavailable');
      })
      .catch(() => {
        if (!cancelled) setPhase('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const keep = useCallback((next: WillWorking): boolean => {
    const kept = saveVisitorWill(next);
    setSaveState(kept ? 'saved' : 'failed');
    return kept;
  }, []);

  const update = useCallback(
    (change: (working: WillWorking) => WillWorking) => {
      const next = change(latest.current);
      if (next === latest.current) return;
      latest.current = next;
      setWorking(next);
      keep(next);
    },
    [keep],
  );

  const saveNow = useCallback(async () => {
    // Nothing is kept until the visitor answers something.
    if (saveState === 'idle') return true;
    return keep(latest.current);
  }, [keep, saveState]);

  const startAgain = useCallback(async () => {
    forgetVisitorWill();
    const fresh = start ? start() : emptyWorking();
    latest.current = fresh;
    setWorking(fresh);
    setSaveState('idle');
  }, [start]);

  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  const nothing = useCallback(() => undefined, []);

  const today = saToday();
  const reading = useMemo(() => readQuestionnaire(working, today), [working, today]);

  return {
    phase,
    working,
    reading,
    fromProfile: false,
    visitorAnswers: 'none',
    takeVisitorAnswers: nothing,
    dropVisitorAnswers: nothing,
    saveState,
    update,
    saveNow,
    startAgain,
    reload,
  };
}
