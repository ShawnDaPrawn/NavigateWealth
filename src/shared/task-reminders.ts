/** Intervals offered by the task editor. A disabled reminder is stored as null. */
export const TASK_REMINDER_OPTIONS = [
  { value: 'daily', label: 'Daily' },
  { value: 'every_2_days', label: 'Every 2 days' },
  { value: 'weekly', label: 'Weekly' },
] as const;
export type TaskReminderInterval = (typeof TASK_REMINDER_OPTIONS)[number]['value'];
