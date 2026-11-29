/**
 * Screens everyone against one list, a page of people at a time, so no single
 * request does unbounded work. The server raises an alert for each new
 * possible match and never raises the same one twice, so it is safe to run
 * again after stopping.
 */
import { useRef, useState } from 'react';
import { complianceApi } from '../../api';
import { useComplianceMutation } from '../../hooks';
import type { Person } from '../../subjects';

/** Small enough that one batch against a long list stays inside the server's time limit. */
export const SCREEN_BATCH = 50;

export interface RescreenProgress {
  done: number;
  total: number;
  alerts: number;
}

export interface RescreenResult extends RescreenProgress {
  cancelled: boolean;
}

export function useRescreen() {
  const [progress, setProgress] = useState<RescreenProgress | null>(null);
  const cancelled = useRef(false);

  const run = useComplianceMutation(
    async ({ listId, people }: { listId: string; people: Person[] }): Promise<RescreenResult> => {
      cancelled.current = false;
      const total = people.length;
      let done = 0;
      let alerts = 0;
      setProgress({ done, total, alerts });
      for (let at = 0; at < total && !cancelled.current; at += SCREEN_BATCH) {
        const subjects = people.slice(at, at + SCREEN_BATCH).map((p) => ({
          id: p.id,
          name: p.name,
          ...(p.dateOfBirth ? { dob: p.dateOfBirth } : {}),
          ...(p.idNumber ? { idNumber: p.idNumber } : {}),
        }));
        const result = await complianceApi.screenBatch(listId, subjects);
        done += result.screened;
        alerts += result.alerts;
        setProgress({ done, total, alerts });
      }
      return { done, total, alerts, cancelled: cancelled.current };
    },
  );

  return {
    progress,
    result: run.data ?? null,
    error: run.error,
    isRunning: run.isPending,
    start: (listId: string, people: Person[]) => run.mutate({ listId, people }),
    /** Stops after the page being screened now. */
    cancel: () => {
      cancelled.current = true;
    },
  };
}
