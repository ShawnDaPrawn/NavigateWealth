/**
 * Task Management Module - Board Hook
 * Navigate Wealth Admin Dashboard
 *
 * State for the board's three columns: To do, Review and Completed.
 * - Filter and page state
 * - Tasks grouped into columns, in each column's saved order
 * - Drag and drop: a card moves within its column, goes for review from
 *   To do, or reopens from Completed. A card reaches Completed only by
 *   approval on its review card.
 *
 * @module tasks/hooks/useTaskBoard
 */

import { useState, useMemo, useEffect } from 'react';
import { DropResult } from '@hello-pangea/dnd';
import { toast } from 'sonner';
import type { Task, TaskFilters, TaskModalMode } from '../types';
import { useMoveTask, useReorderTasks } from './useTaskMutations';
import { applyFilters, groupByStatus } from '../utils';
import { tasksForScope } from '../taskOwnership';
import {
  BOARD_COLUMNS,
  canSendForReview,
  columnOf,
  isBoardColumn,
  type BoardColumn,
} from '../taskReview';

// ============================================================================
// HOOK
// ============================================================================

/**
 * Task board state management hook
 *
 * @param tasks - Array of all tasks
 * @param scope - Whose tasks to show ("all", "mine" or "owner-<id>")
 * @param selfId - The signed-in person, for "mine"
 * @returns Board state and handlers
 */
export function useTaskBoard(tasks: Task[] = [], scope = 'all', selfId?: string) {
  // ============================================================================
  // STATE
  // ============================================================================

  const [filters, setFilters] = useState<TaskFilters>({
    search: '',
    status: 'all',
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [modalMode, setModalMode] = useState<TaskModalMode>('create');
  const [showArchived, setShowArchived] = useState(false);
  /** The task being sent for review, while its dialog is open. */
  const [sending, setSending] = useState<Task | null>(null);

  const moveTask = useMoveTask();
  const reorderTasks = useReorderTasks();

  // ============================================================================
  // EFFECTS
  // ============================================================================

  /**
   * Update selected task when tasks change
   * Keeps modal in sync with latest task data
   * Uses ID-based comparison to prevent unnecessary re-renders
   */
  useEffect(() => {
    if (!selectedTask || !isModalOpen) return;

    const updatedTask = tasks.find((task) => task.id === selectedTask.id);
    if (updatedTask) {
      // Staff updates do not change the task's edit timestamp.
      if (
        updatedTask.created_at !== selectedTask.created_at ||
        updatedTask.updated_at !== selectedTask.updated_at ||
        updatedTask.last_update_at !== selectedTask.last_update_at
      ) {
        setSelectedTask(updatedTask);
      }
    } else {
      // Task was deleted - close modal
      setIsModalOpen(false);
      setSelectedTask(null);
    }
  }, [tasks, isModalOpen, selectedTask]);

  // ============================================================================
  // COMPUTED VALUES
  // ============================================================================

  /**
   * Apply all active filters to tasks
   * Uses centralized filter utility
   */
  const filteredTasks = useMemo(() => {
    return applyFilters(tasksForScope(tasks, scope, selfId), {
      ...filters,
      search: filters.search.trim(),
      showArchived,
    });
  }, [tasks, filters, showArchived, scope, selfId]);

  /** Filtered tasks by stored status, for the counts and filters. */
  const tasksByStatus = useMemo(() => groupByStatus(filteredTasks), [filteredTasks]);

  /** Filtered tasks by column, each column in its saved order. */
  const tasksByColumn = useMemo(() => {
    const grouped: Record<BoardColumn, Task[]> = { todo: [], review: [], completed: [] };
    for (const task of filteredTasks) {
      const column = columnOf(task.status);
      if (column) grouped[column].push(task);
    }
    for (const column of BOARD_COLUMNS) grouped[column].sort((a, b) => a.sort_order - b.sort_order);
    return grouped;
  }, [filteredTasks]);

  // ============================================================================
  // DRAG & DROP HANDLERS
  // ============================================================================

  // A partial column's indices are not the underlying team's sort order.
  const canReorder = scope === 'all' && !filters.search.trim();

  /**
   * Handle drag end event. Within a column the cards are reordered. To do →
   * Review opens "Send for review"; Completed → To do reopens the task. A
   * card in Review opens, to be approved or sent back there.
   */
  const handleDragEnd = async (result: DropResult) => {
    const { source, destination, draggableId } = result;

    // Dropped outside a droppable area
    if (!destination || !canReorder) return;
    if (!isBoardColumn(source.droppableId) || !isBoardColumn(destination.droppableId)) return;

    const from = source.droppableId;
    const to = destination.droppableId;

    // Same position - no change
    if (from === to && source.index === destination.index) return;

    const sourceTasks = [...tasksByColumn[from]];
    const task = sourceTasks[source.index];
    // A background refresh may have changed the column during the drag.
    if (task?.id !== draggableId) return;

    if (from === to) {
      sourceTasks.splice(source.index, 1);
      sourceTasks.splice(destination.index, 0, task);
      await reorderTasks.mutateAsync(
        sourceTasks.map((item, index) => ({ ...item, sort_order: index })),
      );
      return;
    }

    if (from === 'todo' && to === 'review') {
      if (canSendForReview(task)) setSending(task);
      else toast.error('A template is not sent for review');
      return;
    }
    if (from === 'completed' && to === 'todo') {
      const destTasks = [...tasksByColumn.todo];
      destTasks.splice(destination.index, 0, task);
      await moveTask.mutateAsync({
        taskId: draggableId,
        newStatus: 'in_progress',
        newSortOrder: destination.index,
      });
      await reorderTasks.mutateAsync(
        destTasks.map((item, index) => ({
          ...item,
          ...(item.id === task.id && { status: 'in_progress' as const }),
          sort_order: index,
        })),
      );
      return;
    }
    if (from === 'review') {
      handleViewTask(task);
      return;
    }
    toast.error(
      to === 'completed'
        ? 'Send it for review first. It is completed when the review is approved.'
        : 'Reopen it in To do first.',
    );
  };

  // ============================================================================
  // MODAL HANDLERS
  // ============================================================================

  /**
   * Open modal in create mode
   */
  const handleCreateTask = () => {
    setSelectedTask(null);
    setModalMode('create');
    setIsModalOpen(true);
  };

  /**
   * Open modal in edit mode with task
   */
  const handleEditTask = (task: Task) => {
    setSelectedTask(task);
    setModalMode('edit');
    setIsModalOpen(true);
  };

  /**
   * Open modal in view mode with task
   */
  const handleViewTask = (task: Task) => {
    setSelectedTask(task);
    setModalMode('view');
    setIsModalOpen(true);
  };

  /**
   * Close modal and reset state
   */
  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedTask(null);
  };

  /**
   * Change modal mode (e.g., view → edit)
   */
  const handleModeChange = (newMode: TaskModalMode) => {
    setModalMode(newMode);
  };

  // ============================================================================
  // RETURN
  // ============================================================================

  return {
    // Filter state
    filters,
    setFilters,

    // Modal state
    isModalOpen,
    setIsModalOpen,
    selectedTask,
    modalMode,

    // View state
    showArchived,
    setShowArchived,

    // Computed data
    tasksByStatus,
    tasksByColumn,

    // Send for review
    sending,
    setSending,

    canReorder,

    // Event handlers
    handleDragEnd,
    handleCreateTask,
    handleEditTask,
    handleViewTask,
    handleCloseModal,
    handleModeChange,
  };
}
