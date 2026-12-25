/**
 * Shell entry — what the admin frame needs from this module before the
 * module itself is opened. Keep it to light, side-effect-free re-exports: see
 * the "Shell entries" note in
 * `src/components/admin/moduleLoaders.ts`.
 */
export { TasksSkeleton } from './components/TasksSkeleton';
export { taskAddress } from './taskLink';
export { statusLine } from './taskReview';
export type { TaskStatus } from './types';
export { ClientTasks } from './components/ClientTasks';
