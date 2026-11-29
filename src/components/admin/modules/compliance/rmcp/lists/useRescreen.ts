/**
 * Screens everyone against one list, a page of people at a time, so no single
 * request does unbounded work. The server raises an alert for each new
 * possible match and never raises the same one twice, so it is safe to run
 * again after stopping.
 *
 * The run is also written to the screening history: opened before the first
 * page and closed after the last. The history is a record of the run, not a
 * condition of it, so screening carries on if that record cannot be written.
 */
import { useRef, useState } from 'react';
import { complianceApi } from '../../api';
import { useComplianceMutation } from '../../hooks';
import type { RescreenSubject } from '../../../../../../shared/compliance';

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

async function openRun(listId: string, total: number): Promise<string | undefined> {
  try {
    return (await complianceApi.startScreeningRun(listId, total)).id;
  } catch {
    return undefined;
  }
}

async function closeRun(runId: string | undefined, cancelled: boolean): Promise<void> {
  if (!runId) return;
  try {
    await complianceApi.finishScreeningRun(runId, cancelled);
  } catch {
    // The run stays open in the history and is shown as not finished.
  }
}

export function useRescreen() {
  const [progress, setProgress] = useState<RescreenProgress | null>(null);
  const cancelled = useRef(false);

  const run = useComplianceMutation(
    async ({
      listId,
      people,
    }: {
      listId: string;
      people: RescreenSubject[];
    }): Promise<RescreenResult> => {
      cancelled.current = false;
      const total = people.length;
      let done = 0;
      let alerts = 0;
      setProgress({ done, total, alerts });
      const runId = await openRun(listId, total);
      try {
        for (let at = 0; at < total && !cancelled.current; at += SCREEN_BATCH) {
          // Clients, staff, companies, trusts and the people behind each entity,
          // exactly as the server builds the population it checks against.
          const subjects = people.slice(at, at + SCREEN_BATCH).map((p) => ({
            id: p.id,
            name: p.name,
            ...(p.aliases?.length ? { aliases: p.aliases } : {}),
            ...(p.dob ? { dob: p.dob } : {}),
            ...(p.idNumber ? { idNumber: p.idNumber } : {}),
            ...(p.label ? { label: p.label } : {}),
          }));
          const result = await complianceApi.screenBatch(listId, subjects, runId);
          done += result.screened;
          alerts += result.alerts;
          setProgress({ done, total, alerts });
        }
      } catch (error) {
        await closeRun(runId, true);
        throw error;
      }
      await closeRun(runId, cancelled.current);
      return { done, total, alerts, cancelled: cancelled.current };
    },
  );

  return {
    progress,
    result: run.data ?? null,
    error: run.error,
    isRunning: run.isPending,
    start: (listId: string, people: RescreenSubject[]) => run.mutate({ listId, people }),
    /** Stops after the page being screened now. */
    cancel: () => {
      cancelled.current = true;
    },
  };
}
