/**
 * Shell entry — what the admin frame needs from this module before the
 * module itself is opened. Keep it to light, side-effect-free re-exports: see
 * the "Shell entries" note in
 * `src/components/admin/moduleLoaders.ts`.
 */
export { TasksSkeleton } from './components/TasksSkeleton';
export { clientAddress, taskAddress } from './taskLink';
export { ClientSearch } from './components/ClientSearch';
export { clientLabel, type ClientOption } from './taskClientApi';
export { AgentAvatar, PersonAvatar } from './components/PersonAvatar';
export { agentLine, COLUMN_LABELS, columnOf, statusLine } from './taskReview';
export type { Task, TaskStatus } from './types';
export { useTaskGlance, type TaskGlance } from './hooks/useTaskGlance';
export { ClientTasks } from './components/ClientTasks';
