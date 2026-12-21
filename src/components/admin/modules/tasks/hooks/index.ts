/**
 * Task Management Module - Hooks Index
 * Navigate Wealth Admin Dashboard
 *
 * Centralized exports for all task-related hooks
 *
 * @module tasks/hooks
 */

// Query hooks
export { useTasks, useTask, useTaskStats, useTaskPeople, taskKeys } from './useTaskQueries';

// Mutation hooks
export {
  useCreateTask,
  useUpdateTask,
  useDeleteTask,
  useMoveTask,
  useReorderTasks,
  useDuplicateTask,
  useArchiveTask,
  useUnarchiveTask,
} from './useTaskMutations';

// Board hooks
export { useTaskBoard } from './useTaskBoard';
export { useBoardClients } from './useTaskClient';
