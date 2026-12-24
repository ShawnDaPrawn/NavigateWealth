import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { VASCO_AGENT_ID, type TaskAgentChange } from '../../../../../shared/task-agents';
import { pendingCountsKeys, tasksKeys } from '../../../../../utils/queryKeys';
import { manualApi } from '../api';
import { taskKeys } from './useTaskQueries';

/** While an agent holds the card its notes and its move to Review appear by themselves. */
const POLL_MS = 15_000;
/** Vasco is done within a minute. */
const VASCO_POLL_MS = 5_000;

export function useTaskAgent(taskId: string) {
  const client = useQueryClient();
  const queryKey = tasksKeys.agent(taskId);
  const view = useQuery({
    queryKey,
    queryFn: () => manualApi.agent(taskId),
    retry: false,
    meta: { persist: false },
    refetchInterval: ({ state }) => {
      const work = state.data?.work;
      // Keep checking after an outage, even if the first read failed.
      if (state.status === 'error') return POLL_MS;
      if (work?.state !== 'given') return false;
      return work.agentId === VASCO_AGENT_ID ? VASCO_POLL_MS : POLL_MS;
    },
  });
  const work = view.data?.work;
  const held = work?.state === 'given';
  const stamp = view.data && (work ? work.id + work.state + work.changedAt : 'none');
  const seen = useRef(stamp);

  // The board's label, the checklist, the files and the card's status move with the agent's work.
  useEffect(() => {
    if (!stamp || seen.current === stamp) return;
    const first = !seen.current;
    seen.current = stamp;
    // The first successful read may already be in Review after a failed load.
    if (first && work?.state !== 'review') return;
    for (const key of [
      taskKeys.lists(),
      taskKeys.stats(),
      pendingCountsKeys.all,
      tasksKeys.checklist(taskId),
      tasksKeys.files(taskId),
    ])
      void client.invalidateQueries({ queryKey: key });
  }, [client, stamp, taskId, work?.state]);

  // Each poll may follow a new note.
  const polled = view.dataUpdatedAt;
  useEffect(() => {
    if (held && polled) void client.invalidateQueries({ queryKey: tasksKeys.comments(taskId) });
  }, [client, held, polled, taskId]);

  const change = useMutation({
    mutationKey: queryKey,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (input: TaskAgentChange) => manualApi.changeAgent(taskId, input),
    onSuccess: async (data, input) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, data);
      const name = data.work?.agentName ?? 'the agent';
      toast.success(
        { give: 'Given to ' + name, answer: 'Answer sent to ' + name, stop: 'Taken back' }[
          input.action
        ],
      );
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: tasksKeys.comments(taskId) });
    },
  });
  return { view, change };
}
