/**
 * Tests for useTaskBoard hook
 *
 * Mocked dependencies (paths relative to hooks/__tests__/):
 *   - '../useTaskMutations'   → useMoveTask, useReorderTasks
 *   - '../../utils'          → applyFilters, groupByStatus
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTaskBoard } from '../useTaskBoard';
import type { Task, TaskStatus } from '../../types';

// ============================================================================
// MOCK SPIES
// ============================================================================

const mockMutateAsync = vi.fn();
const mockMoveTaskMutate = vi.fn();
const mockReorderTasksMutate = vi.fn();
const mockApplyFilters = vi.fn();
const mockGroupByStatus = vi.fn();

vi.mock('../useTaskMutations', () => ({
  useMoveTask: () => ({
    mutate: (...args: unknown[]) => mockMoveTaskMutate(...args),
    mutateAsync: (...args: unknown[]) => mockMutateAsync(...args),
    isPending: false,
  }),
  useReorderTasks: () => ({
    mutate: (...args: unknown[]) => mockReorderTasksMutate(...args),
    mutateAsync: (...args: unknown[]) => mockMutateAsync(...args),
    isPending: false,
  }),
}));

const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { error: toastError } }));

vi.mock('../../utils', () => ({
  applyFilters: (...args: unknown[]) => mockApplyFilters(...args),
  groupByStatus: (...args: unknown[]) => mockGroupByStatus(...args),
}));

// ============================================================================
// HELPERS
// ============================================================================

function makeTask(id: string, status: TaskStatus = 'new', sort_order = 0): Task {
  return {
    id,
    title: `Task ${id}`,
    description: null,
    status,
    priority: 'medium',
    reminder_frequency: null,
    last_reminder_sent: null,
    is_template: false,
    due_date: null,
    assignee_initials: null,
    assignee_id: null,
    tags: [],
    category: null,
    created_by: 'user-1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    completed_at: null,
    sort_order,
  };
}

// ============================================================================
// SETUP
// ============================================================================

beforeEach(() => {
  vi.clearAllMocks();
  // Default passthrough behaviour so tests that don't care about
  // filter/group logic still get sensible return values.
  mockApplyFilters.mockImplementation((tasks: Task[]) => tasks);
  mockGroupByStatus.mockImplementation((_tasks: Task[]) => ({}));
  mockMutateAsync.mockResolvedValue(undefined);
});

// ============================================================================
// STRUCTURE
// ============================================================================

describe('useTaskBoard – return structure', () => {
  it('returns all expected keys', () => {
    const { result } = renderHook(() => useTaskBoard([]));
    const keys = [
      'filters',
      'setFilters',
      'isModalOpen',
      'setIsModalOpen',
      'selectedTask',
      'modalMode',
      'showArchived',
      'setShowArchived',
      'tasksByStatus',
      'tasksByColumn',
      'sending',
      'setSending',
      'handleDragEnd',
      'handleCreateTask',
      'handleEditTask',
      'handleViewTask',
      'handleCloseModal',
      'handleModeChange',
    ];
    keys.forEach((key) => {
      expect(result.current).toHaveProperty(key);
    });
  });

  it('starts with default filter values', () => {
    const { result } = renderHook(() => useTaskBoard([]));
    expect(result.current.filters).toEqual({ search: '', status: 'all' });
  });

  it('starts with modal closed and no selected task', () => {
    const { result } = renderHook(() => useTaskBoard([]));
    expect(result.current.isModalOpen).toBe(false);
    expect(result.current.selectedTask).toBeNull();
  });

  it('starts with modalMode set to "create"', () => {
    const { result } = renderHook(() => useTaskBoard([]));
    expect(result.current.modalMode).toBe('create');
  });

  it('starts with showArchived set to false', () => {
    const { result } = renderHook(() => useTaskBoard([]));
    expect(result.current.showArchived).toBe(false);
  });
});

// ============================================================================
// setFilters
// ============================================================================

describe('setFilters', () => {
  it('updates filter state', () => {
    const { result } = renderHook(() => useTaskBoard([]));

    act(() => {
      result.current.setFilters({ search: 'hello', status: 'new' });
    });

    expect(result.current.filters).toEqual({ search: 'hello', status: 'new' });
  });
});

describe('tasksByColumn', () => {
  it('puts new, started and waiting tasks in To do, in their saved order', () => {
    const tasks = [
      makeTask('waiting', 'waiting_client', 2),
      makeTask('started', 'in_progress', 1),
      makeTask('fresh', 'new', 3),
      makeTask('blocked', 'blocked', 0),
      makeTask('review', 'awaiting_approval'),
      makeTask('done', 'completed'),
      makeTask('gone', 'archived'),
    ];
    const { result } = renderHook(() => useTaskBoard(tasks));
    const ids = (column: 'todo' | 'review' | 'completed') =>
      result.current.tasksByColumn[column].map((task) => task.id);
    expect(ids('todo')).toEqual(['blocked', 'started', 'waiting', 'fresh']);
    expect(ids('review')).toEqual(['review']);
    expect(ids('completed')).toEqual(['done']);
  });
});

// ============================================================================
// MODAL HANDLERS
// ============================================================================

describe('handleCreateTask', () => {
  it('opens the modal', () => {
    const { result } = renderHook(() => useTaskBoard([]));

    act(() => {
      result.current.handleCreateTask();
    });

    expect(result.current.isModalOpen).toBe(true);
  });

  it('sets modalMode to "create"', () => {
    const { result } = renderHook(() => useTaskBoard([]));

    act(() => {
      result.current.handleCreateTask();
    });

    expect(result.current.modalMode).toBe('create');
  });

  it('sets selectedTask to null', () => {
    const task = makeTask('t1');
    const { result } = renderHook(() => useTaskBoard([task]));

    // First set a selected task via edit
    act(() => {
      result.current.handleEditTask(task);
    });
    expect(result.current.selectedTask).toEqual(task);

    // Then switch to create mode
    act(() => {
      result.current.handleCreateTask();
    });

    expect(result.current.selectedTask).toBeNull();
  });
});

describe('handleEditTask', () => {
  it('opens the modal with mode "edit"', () => {
    const task = makeTask('t1');
    const { result } = renderHook(() => useTaskBoard([task]));

    act(() => {
      result.current.handleEditTask(task);
    });

    expect(result.current.isModalOpen).toBe(true);
    expect(result.current.modalMode).toBe('edit');
  });

  it('sets selectedTask to the provided task', () => {
    const task = makeTask('t1');
    const { result } = renderHook(() => useTaskBoard([task]));

    act(() => {
      result.current.handleEditTask(task);
    });

    expect(result.current.selectedTask).toEqual(task);
  });
});

describe('handleViewTask', () => {
  it('opens the modal with mode "view"', () => {
    const task = makeTask('t2');
    const { result } = renderHook(() => useTaskBoard([task]));

    act(() => {
      result.current.handleViewTask(task);
    });

    expect(result.current.isModalOpen).toBe(true);
    expect(result.current.modalMode).toBe('view');
  });

  it('sets selectedTask to the provided task', () => {
    const task = makeTask('t2');
    const { result } = renderHook(() => useTaskBoard([task]));

    act(() => {
      result.current.handleViewTask(task);
    });

    expect(result.current.selectedTask).toEqual(task);
  });
});

describe('handleCloseModal', () => {
  it('closes the modal', () => {
    const task = makeTask('t1');
    const { result } = renderHook(() => useTaskBoard([task]));

    act(() => {
      result.current.handleEditTask(task);
    });

    act(() => {
      result.current.handleCloseModal();
    });

    expect(result.current.isModalOpen).toBe(false);
  });

  it('clears selectedTask', () => {
    const task = makeTask('t1');
    const { result } = renderHook(() => useTaskBoard([task]));

    act(() => {
      result.current.handleEditTask(task);
    });
    expect(result.current.selectedTask).not.toBeNull();

    act(() => {
      result.current.handleCloseModal();
    });

    expect(result.current.selectedTask).toBeNull();
  });
});

// ============================================================================
// COMPUTED VALUES
// ============================================================================

describe('tasksByStatus', () => {
  it('calls groupByStatus with the filtered tasks', () => {
    const tasks = [makeTask('t1', 'new'), makeTask('t2', 'in_progress')];
    mockApplyFilters.mockReturnValue(tasks);
    mockGroupByStatus.mockReturnValue({ new: [tasks[0]], in_progress: [tasks[1]], completed: [] });

    const { result } = renderHook(() => useTaskBoard(tasks));

    expect(mockGroupByStatus).toHaveBeenCalledWith(tasks);
    expect(result.current.tasksByStatus).toEqual({
      new: [tasks[0]],
      in_progress: [tasks[1]],
      completed: [],
    });
  });
});

describe('filteredTasks (via applyFilters)', () => {
  it('calls applyFilters with the tasks and current filter state', () => {
    const tasks = [makeTask('t1')];
    mockApplyFilters.mockReturnValue(tasks);

    renderHook(() => useTaskBoard(tasks));

    expect(mockApplyFilters).toHaveBeenCalledWith(
      tasks,
      expect.objectContaining({ search: '', status: 'all', showArchived: false }),
    );
  });

  it('re-applies filters when filters state changes', () => {
    const tasks = [makeTask('t1')];
    const { result } = renderHook(() => useTaskBoard(tasks));

    act(() => {
      result.current.setFilters({ search: 'foo', status: 'all' });
    });

    expect(mockApplyFilters).toHaveBeenCalledWith(
      tasks,
      expect.objectContaining({ search: 'foo' }),
    );
  });
});

// ============================================================================
// handleDragEnd
// ============================================================================

const drag = (draggableId: string, from: string, index: number, to: string | null, at = 0) => ({
  draggableId,
  type: 'DEFAULT',
  source: { droppableId: from, index },
  destination: to ? { droppableId: to, index: at } : null,
  reason: 'DROP' as const,
  mode: 'FLUID' as const,
  combine: null,
});

describe('handleDragEnd', () => {
  it('shows participants once, excludes unassigned work and never reorders hidden rows', async () => {
    const tasks = [
      makeTask('other'),
      { ...makeTask('one'), collaborator_ids: ['me'] },
      { ...makeTask('two'), reviewer_id: 'me' },
    ];
    const { result } = renderHook(() => useTaskBoard(tasks, 'mine', 'me'));
    expect(mockApplyFilters).toHaveBeenCalledWith(tasks.slice(1), expect.anything());
    expect(result.current.canReorder).toBe(false);
    await act(async () => result.current.handleDragEnd(drag('one', 'todo', 0, 'todo', 1)));
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });

  it('does nothing when destination is null or the position is the same', async () => {
    const tasks = [makeTask('t1', 'new', 0), makeTask('t2', 'new', 1)];
    const { result } = renderHook(() => useTaskBoard(tasks));
    await act(async () => result.current.handleDragEnd(drag('t1', 'todo', 0, null)));
    await act(async () => result.current.handleDragEnd(drag('t1', 'todo', 0, 'todo', 0)));
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });

  it('reorders a column holding new, started and waiting tasks', async () => {
    const tasks = [makeTask('t1', 'new', 0), makeTask('t2', 'waiting_client', 1)];
    const { result } = renderHook(() => useTaskBoard(tasks));
    await act(async () => result.current.handleDragEnd(drag('t1', 'todo', 0, 'todo', 1)));
    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    expect(mockMutateAsync).toHaveBeenCalledWith([
      expect.objectContaining({ id: 't2', sort_order: 0 }),
      expect.objectContaining({ id: 't1', sort_order: 1 }),
    ]);
  });

  it('opens Send for review when a card is dragged from To do to Review, and moves nothing', async () => {
    const task = makeTask('t1', 'in_progress');
    const { result } = renderHook(() => useTaskBoard([task]));
    await act(async () => result.current.handleDragEnd(drag('t1', 'todo', 0, 'review')));
    expect(result.current.sending).toEqual(task);
    expect(mockMutateAsync).not.toHaveBeenCalled();
    act(() => result.current.setSending(null));
    expect(result.current.sending).toBeNull();
  });

  it('does not send a template for review', async () => {
    const { result } = renderHook(() => useTaskBoard([{ ...makeTask('t1'), is_template: true }]));
    await act(async () => result.current.handleDragEnd(drag('t1', 'todo', 0, 'review')));
    expect(result.current.sending).toBeNull();
    expect(toastError).toHaveBeenCalledWith('A template is not sent for review');
  });

  it('refuses to move a card straight to Completed', async () => {
    const { result } = renderHook(() => useTaskBoard([makeTask('t1', 'in_progress')]));
    await act(async () => result.current.handleDragEnd(drag('t1', 'todo', 0, 'completed')));
    expect(mockMutateAsync).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/^Send it for review first/));
  });

  it('reopens a completed card dragged back to To do as started', async () => {
    const tasks = [makeTask('open', 'new', 0), makeTask('done', 'completed', 0)];
    const { result } = renderHook(() => useTaskBoard(tasks));
    await act(async () => result.current.handleDragEnd(drag('done', 'completed', 0, 'todo', 0)));
    expect(mockMutateAsync).toHaveBeenNthCalledWith(1, {
      taskId: 'done',
      newStatus: 'in_progress',
      newSortOrder: 0,
    });
    expect(mockMutateAsync).toHaveBeenNthCalledWith(2, [
      expect.objectContaining({ id: 'done', status: 'in_progress', sort_order: 0 }),
      expect.objectContaining({ id: 'open', sort_order: 1 }),
    ]);
  });

  it('opens a card in Review instead of moving it, to be approved or sent back there', async () => {
    const task = makeTask('t1', 'awaiting_approval');
    const { result } = renderHook(() => useTaskBoard([task]));
    await act(async () => result.current.handleDragEnd(drag('t1', 'review', 0, 'completed')));
    expect(mockMutateAsync).not.toHaveBeenCalled();
    expect(result.current.isModalOpen).toBe(true);
    expect(result.current.selectedTask).toEqual(task);
  });

  it('refuses to move a completed card into Review', async () => {
    const { result } = renderHook(() => useTaskBoard([makeTask('t1', 'completed')]));
    await act(async () => result.current.handleDragEnd(drag('t1', 'completed', 0, 'review')));
    expect(mockMutateAsync).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith('Reopen it in To do first.');
  });
});
