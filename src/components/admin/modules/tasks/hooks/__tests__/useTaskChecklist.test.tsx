/** Ticking a step moves the board card's count without reading the whole board again. */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { tasksKeys } from '../../../../../../utils/queryKeys';
import type { Task, TaskChecklistItem } from '../../types';

const steps: TaskChecklistItem[] = [
  { id: 's1', text: 'Call the provider', completed: true },
  { id: 's2', text: 'File the letter', completed: false },
];
vi.mock('../../api', () => ({
  TasksAPI: {
    getChecklist: vi.fn(async () => steps),
    saveChecklist: vi.fn(async (_: string, items: TaskChecklistItem[]) => items),
  },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from 'sonner';
import { APIError } from '../../../../../../utils/api/client';
import { TasksAPI } from '../../api';
import { useTaskChecklist } from '../useTaskChecklist';

describe('the checklist and the board', () => {
  it('updates the count on the task’s card and leaves the other cards alone', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const board = [
      { id: 't', title: 'Mine', checklist_progress: { done: 1, total: 2 } },
      { id: 'other', title: 'Other', checklist_progress: { done: 0, total: 4 } },
    ] as Task[];
    client.setQueryData(tasksKeys.lists(), board);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useTaskChecklist('t', true, true), { wrapper });
    await waitFor(() => expect(result.current.disabled).toBe(false));

    act(() => result.current.handleToggleChecklistItem('s2'));
    await waitFor(() =>
      expect(client.getQueryData<Task[]>(tasksKeys.lists())?.[0].checklist_progress).toEqual({
        done: 2,
        total: 2,
      }),
    );
    expect(client.getQueryData<Task[]>(tasksKeys.lists())?.[1]).toBe(board[1]);

    await waitFor(() => expect(result.current.disabled).toBe(false));
    act(() => result.current.handleDeleteChecklistItem('s1'));
    await waitFor(() =>
      expect(client.getQueryData<Task[]>(tasksKeys.lists())?.[0].checklist_progress).toEqual({
        done: 1,
        total: 1,
      }),
    );
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: tasksKeys.lists() });
  });

  it('sends the list as it was seen, and reads it again when an agent changed it first', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useTaskChecklist('t', true, true), { wrapper });
    await waitFor(() => expect(result.current.disabled).toBe(false));
    const cause = new APIError('The checklist changed. Check it and try again.', 409);
    vi.mocked(TasksAPI.saveChecklist).mockRejectedValueOnce(
      Object.assign(new Error(cause.message), { details: cause }),
    );
    const ticked = [
      { ...steps[0], done_by: 'Claude (agent)' },
      { ...steps[1], completed: true },
    ];
    vi.mocked(TasksAPI.getChecklist).mockResolvedValueOnce(ticked);
    act(() => result.current.handleToggleChecklistItem('s1'));
    await waitFor(() => expect(result.current.checklistItems).toEqual(ticked));
    expect(vi.mocked(TasksAPI.saveChecklist).mock.lastCall?.[2]).toEqual(steps);
    expect(toast.error).toHaveBeenCalledWith('The checklist changed. Check it and try again.');
  });
});
