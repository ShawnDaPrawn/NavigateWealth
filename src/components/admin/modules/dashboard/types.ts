import { LucideIcon } from 'lucide-react';
import type { TaskPriority } from '../tasks';

// Re-export TaskPriority so dashboard/utils.ts and other consumers can import it from here
export type { TaskPriority };

export interface DashboardKPI {
  title: string;
  value: string | number;
  change: number;
  icon: LucideIcon;
  format?: 'number' | 'currency' | 'percentage';
  subtitle?: string;
  trend?: 'up' | 'down' | 'neutral';
  /** No percentage change for this figure (e.g. Tasks: open · completed). */
  hideChange?: boolean;
  /** A word after the number, in smaller type (Tasks: "203 open"). */
  valueSuffix?: string;
  /** When true, the card renders its own skeleton state regardless of grid-level loading */
  loading?: boolean;
}

export interface DashboardStats {
  total_clients: number;
  pending_applications: number;
  pending_tasks: number;
  new_this_month: number;
  new_last_month: number;
  /** New applications in the asked-for dashboard period and the one before it. */
  new_in_period?: number;
  new_previous_period?: number;
  total_completed?: number;
  avg_completion_time?: number;
}

export interface DashboardMetrics {
  activePolicies: number;
  newPoliciesCount: number;
  completedFNAs: number;
  pendingFNAs: number;
  totalPoliciesValue?: number;
  avgPolicyValue?: number;
}

export interface TaskDueToday {
  id: string;
  title: string;
  description?: string;
  due_date: string;
  priority: TaskPriority;
  status?: DashboardTaskStatus;
  assigned_to?: string;
  client_id?: string;
  category?: string;
}

/**
 * Dashboard-specific task status.
 * Differs from the tasks module's TaskStatus because the dashboard widget
 * uses a simplified status vocabulary from the server's due-today endpoint.
 */
export type DashboardTaskStatus = 'todo' | 'in_progress' | 'completed' | 'cancelled';

export interface SystemActivity {
  type: SystemActivityType;
  count: number;
  growth: number;
  label: string;
  description?: string;
  color?: 'blue' | 'green' | 'orange' | 'red' | 'purple';
}

export type SystemActivityType =
  | 'new_applications'
  | 'new_policies'
  | 'completed_fnas'
  | 'pending_tasks'
  | 'completed_tasks'
  | 'pending_signatures';

export interface QuickAction {
  id: string;
  label: string;
  description?: string;
  icon: LucideIcon;
  module?: string;
  onClick?: () => void;
  variant?: 'default' | 'outline' | 'secondary' | 'ghost';
  badgeCount?: number;
}

export interface KPICardProps {
  title: string;
  value: string | number;
  change: number;
  icon: LucideIcon;
  format?: 'number' | 'currency' | 'percentage';
  subtitle?: string;
  onClick?: () => void;
  hideChange?: boolean;
  valueSuffix?: string;
  loading?: boolean;
}

export interface KPIGridProps {
  kpis: DashboardKPI[];
  loading?: boolean;
  columns?: 2 | 3 | 4;
}

export interface TasksWidgetProps {
  onNewTask?: () => void;
  onModuleChange?: (module: string) => void;
  onViewTask?: (taskId: string) => void;
  maxTasks?: number;
}

export interface SystemActivityCardProps {
  onViewDetails?: (activityType: SystemActivityType) => void;
  onModuleChange?: (module: string) => void;
  loading?: boolean;
}

export interface QuickActionsCardProps {
  onModuleChange?: (module: string) => void;
  customActions?: QuickAction[];
}

export interface DashboardModuleProps {
  onModuleChange?: (module: string) => void;
  /** Called when a task is clicked in the Due Today widget — provides the task ID */
  onViewTask?: (taskId: string) => void;
}

export interface DashboardStatsResponse {
  success: boolean;
  data: DashboardStats;
  error?: string;
}

export interface DashboardMetricsResponse {
  success: boolean;
  data: DashboardMetrics;
  error?: string;
}

export interface TasksDueTodayResponse {
  success: boolean;
  data: TaskDueToday[];
  error?: string;
}

export interface SystemActivityResponse {
  success: boolean;
  data: SystemActivity[];
  error?: string;
}

export type ValueFormat = 'number' | 'currency' | 'percentage';
export type TrendDirection = 'up' | 'down' | 'neutral';
/** The "Practice at a glance" period (?period= in the address). */
export type DashboardPeriod = 'month' | '30d' | 'year';

export type TimePeriod = 'today' | 'week' | 'month' | 'quarter' | 'year';
export type DashboardViewMode = 'standard' | 'compact' | 'detailed';
export type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

// ── System Health ─────────────────────────────────────────────────────────────

export interface LastCleanupRun {
  timestamp: string;
  totalKeysFound: number;
  totalKeysDeleted: number;
  durationMs: number;
  retentionDays: number;
}

export interface CleanupRunResult extends LastCleanupRun {
  dryRun: boolean;
  categories: Record<
    string,
    {
      keysFound: number;
      keysDeleted: number;
      sampleKeys: string[];
    }
  >;
}

export interface SystemHealthCardProps {
  onModuleChange?: (module: string) => void;
}

// ── Admin Audit Trail ─────────────────────────────────────────────────────────

export type AuditActionCategory =
  | 'client_lifecycle'
  | 'kv_cleanup'
  | 'configuration'
  | 'bulk_operation'
  | 'security'
  | 'permissions'
  | 'communication'
  | 'compliance'
  | 'system';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AdminAuditEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorRole: string;
  category: AuditActionCategory;
  action: string;
  summary: string;
  severity: AuditSeverity;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditSummary {
  days: number;
  summary: Record<AuditActionCategory, number>;
}

export interface AuditLogWidgetProps {
  onModuleChange?: (module: string) => void;
  maxEntries?: number;
  /** Opens the audit trail page. */
  onViewAll?: () => void;
}

// ── Dashboard Header & Modal Triggers ────────────────────────────────────────

export interface DashboardHeaderProps {
  /** Display name used in the greeting (falls back to a plain greeting) */
  userName?: string;
  /** Opens the audit trail page. */
  onOpenAuditTrail: () => void;
}

export interface SystemHealthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// ── Publications Widget ──────────────────────────────────────────────────────

export interface PublicationsCardProps {
  onModuleChange?: (module: string) => void;
  /** Maximum number of recent articles to list (default 5) */
  maxArticles?: number;
}
