import { moduleSearchParams } from '../../layout/moduleSearchParams';

/**
 * The address of a task's page in To-Do (?module=tasks&task=<id>). Used by
 * the Dashboard's "Due today", Notes ("Open task") and Calendar.
 */
export function taskAddress(taskId: string): URLSearchParams {
  const params = moduleSearchParams('tasks');
  params.set('task', taskId);
  return params;
}

/** What a client or visitor sent in, in Submissions, where a task made from it links back. */
export function submissionAddress(submissionId: string): string {
  const params = moduleSearchParams('submissions');
  params.set('id', submissionId);
  return '?' + params;
}

/** A client's notes in Client Management, where a task's client link opens. */
export function clientAddress(clientId: string): string {
  const params = moduleSearchParams('clients');
  params.set('client', clientId);
  params.set('ctab', 'notes');
  return '?' + params;
}
