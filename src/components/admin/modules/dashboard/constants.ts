export const ENDPOINTS = {
  ADMIN_STATS: '/admin/stats',
  TASKS_DUE_TODAY: '/tasks/due-today?scope=today',
  TASKS_BY_DATE: '/tasks/by-date',
  TASK_STATS: '/tasks/stats',
  DASHBOARD_STATS: '/integrations/dashboard-stats',
  SYSTEM_ACTIVITY: '/dashboard/activity',
  KV_CLEANUP_STATUS: '/kv-cleanup/status',
  KV_CLEANUP_RUN: '/kv-cleanup/run',
  ADMIN_AUDIT_LOG: '/admin-audit/log',
  ADMIN_AUDIT_ACTORS: '/admin-audit/actors',
} as const;
