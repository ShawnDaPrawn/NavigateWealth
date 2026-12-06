/**
 * Saves a draft report in the background. Edits are gathered for a moment and
 * sent as one change; saves run one after another, because the server rewrites
 * the whole report each time and two at once could lose an answer.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { complianceApi, errorText, type ReportPatch } from '../../api';
import { useReportMutation } from '../../hooks';

export type SaveState = 'idle' | 'waiting' | 'saving' | 'saved' | 'failed';

const DELAY_MS = 800;

export function mergePatch(a: ReportPatch | null, b: ReportPatch | null): ReportPatch | null {
  if (!a) return b;
  if (!b) return a;
  const merged: ReportPatch = { ...a, ...b };
  if (a.answers || b.answers) merged.answers = { ...a.answers, ...b.answers };
  if (a.identity || b.identity) merged.identity = { ...a.identity, ...b.identity };
  if (a.relationship || b.relationship) {
    merged.relationship = { ...a.relationship, ...b.relationship };
  }
  if (a.entity || b.entity) merged.entity = { ...a.entity, ...b.entity };
  return merged;
}

export function useDraftSaver(reportId: string) {
  const save = useReportMutation((patch: ReportPatch) =>
    complianceApi.updateReport(reportId, patch),
  );
  const send = save.mutateAsync;
  const waiting = useRef<ReportPatch | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const mounted = useRef(true);
  const [state, setState] = useState<SaveState>('idle');

  /** Send whatever is waiting, after any save already on its way. True when all of it is saved. */
  const flush = useCallback(
    (quiet = false): Promise<boolean> => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      chain.current = chain.current.then(async () => {
        const patch = waiting.current;
        waiting.current = null;
        if (!patch) return true;
        if (mounted.current) setState('saving');
        try {
          await send(patch);
          if (mounted.current) setState(waiting.current ? 'waiting' : 'saved');
          return true;
        } catch (error) {
          // Keep the edits: the next save sends them again with anything newer.
          waiting.current = mergePatch(patch, waiting.current);
          if (mounted.current) setState('failed');
          if (!quiet) toast.error(errorText(error, 'The draft could not be saved. Try again.'));
          return false;
        }
      });
      return chain.current;
    },
    [send],
  );

  /** Remember a change and save it shortly, or at once with `now`. */
  const queue = useCallback(
    (patch: ReportPatch, now = false) => {
      waiting.current = mergePatch(waiting.current, patch);
      setState('waiting');
      if (timer.current) clearTimeout(timer.current);
      if (now) {
        timer.current = null;
        void flush();
      } else {
        timer.current = setTimeout(() => void flush(), DELAY_MS);
      }
    },
    [flush],
  );

  // Leaving the page saves what is still waiting.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void flush(true);
    };
  }, [flush]);

  return { queue, flush, state };
}
