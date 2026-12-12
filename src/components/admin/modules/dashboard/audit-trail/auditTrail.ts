/**
 * Audit trail — labels, the period filter and the export.
 *
 * Pure functions and config (§5.3); no React, so the page and its tests share
 * one source for what a category, a role or a period is called.
 */

import { format } from 'date-fns';
import type { DsTone } from '../../../layout/page';
import type { AdminAuditEntry, AuditActionCategory, AuditActorType, AuditSeverity } from '../types';

// ── Categories and severities ───────────────────────────────────────────────

export const AUDIT_CATEGORIES: readonly AuditActionCategory[] = [
  'activity',
  'client_lifecycle',
  'communication',
  'compliance',
  'configuration',
  'permissions',
  'security',
  'bulk_operation',
  'kv_cleanup',
  'system',
];

export const CATEGORY_LABEL: Record<AuditActionCategory, string> = {
  activity: 'General activity',
  client_lifecycle: 'Client lifecycle',
  communication: 'Communication',
  compliance: 'Compliance',
  configuration: 'Configuration',
  permissions: 'Permissions',
  security: 'Security',
  bulk_operation: 'Bulk operation',
  kv_cleanup: 'Data cleanup',
  system: 'System',
};

export const AUDIT_SEVERITIES: readonly AuditSeverity[] = ['info', 'warning', 'critical'];

export const SEVERITY_LABEL: Record<AuditSeverity, string> = {
  info: 'Info',
  warning: 'Warning',
  critical: 'Critical',
};

export const SEVERITY_TONE: Record<AuditSeverity, DsTone> = {
  info: 'neutral',
  warning: 'warn',
  critical: 'bad',
};

export function categoryLabel(category: string): string {
  return CATEGORY_LABEL[category as AuditActionCategory] ?? humanise(category);
}

// ── Who ─────────────────────────────────────────────────────────────────────

const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super admin',
  'super-admin': 'Super admin',
  admin: 'Admin',
  adviser: 'Adviser',
  paraplanner: 'Paraplanner',
  compliance: 'Compliance',
  service: 'Connected agent',
  system: 'Scheduled job',
};

/** `client_lifecycle` → "Client lifecycle". */
export function humanise(value: string): string {
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : value;
}

export function roleLabel(role: string): string {
  return ROLE_LABEL[role] ?? humanise(role);
}

interface ActorLike {
  actorId: string;
  actorType?: AuditActorType;
  actorRole: string;
  actorName?: string;
}

function actorType(actor: ActorLike): AuditActorType {
  if (actor.actorType) return actor.actorType;
  if (actor.actorRole === 'service') return 'service';
  if (actor.actorRole === 'system') return 'system';
  return 'staff';
}

/**
 * The two lines of the "who" cell: the person, then what they are.
 *
 * Older entries were written without a person (the actor was recorded as
 * "system" with the role "admin"); those say so rather than show a blank.
 */
export function actorLines(actor: ActorLike): { primary: string; secondary: string } {
  const type = actorType(actor);
  if (type === 'service') {
    return { primary: 'Connected agent', secondary: shortId(actor.actorId) };
  }
  if (type === 'system') {
    return { primary: 'Scheduled job', secondary: humanise(actor.actorId) };
  }
  if (actor.actorName) {
    return { primary: actor.actorName, secondary: roleLabel(actor.actorRole) };
  }
  return { primary: roleLabel(actor.actorRole), secondary: 'Name not recorded' };
}

/** One line for the person filter and the export. */
export function actorLabel(actor: ActorLike): string {
  const { primary, secondary } = actorLines(actor);
  return actor.actorName ? primary : `${primary} (${secondary})`;
}

/** `connection:822cf81d-f9ba-…` → "connection 822cf81d". */
export function shortId(id: string): string {
  const [kind, rest] = id.includes(':') ? id.split(/:(.*)/s) : ['', id];
  const short = rest.length > 12 ? rest.slice(0, 8) : rest;
  return kind ? `${kind} ${short}` : short;
}

// ── When ────────────────────────────────────────────────────────────────────

function formatOr(timestamp: string, pattern: string, fallback: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? fallback : format(date, pattern);
}

/** "05 Dec 2026" (§8.3). */
export function formatAuditDate(timestamp: string): string {
  return formatOr(timestamp, 'dd MMM yyyy', timestamp);
}

/** "14:05". */
export function formatAuditTime(timestamp: string): string {
  return formatOr(timestamp, 'HH:mm', '');
}

/** "05 Dec 2026, 14:05:09". */
export function formatAuditDateTime(timestamp: string): string {
  return formatOr(timestamp, 'dd MMM yyyy, HH:mm:ss', timestamp);
}

// ── The period filter ───────────────────────────────────────────────────────

export const AUDIT_PERIODS = ['all', 'today', '7d', '30d', '90d', 'custom'] as const;
export type AuditPeriod = (typeof AUDIT_PERIODS)[number];

export const PERIOD_LABEL: Record<AuditPeriod, string> = {
  all: 'All time',
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  custom: 'Custom dates',
};

const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A `yyyy-MM-dd` value from a date input, or '' when it is not one. */
export function cleanDate(value: string | null | undefined): string {
  return value && DATE_RE.test(value) && !Number.isNaN(new Date(`${value}T00:00:00`).getTime())
    ? value
    : '';
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * The period as the two timestamps the server filters on: `from` inclusive,
 * `to` exclusive. Days are the viewer's own days. Bounds fall on midnight, so
 * the same period asks the same question all day and the answer is cached.
 */
export function periodRange(
  period: AuditPeriod,
  customFrom: string,
  customTo: string,
  now: Date = new Date(),
): { from?: string; to?: string } {
  const today = startOfLocalDay(now);
  switch (period) {
    case 'today':
      return { from: today.toISOString() };
    case '7d':
      return { from: new Date(today.getTime() - 6 * DAY_MS).toISOString() };
    case '30d':
      return { from: new Date(today.getTime() - 29 * DAY_MS).toISOString() };
    case '90d':
      return { from: new Date(today.getTime() - 89 * DAY_MS).toISOString() };
    case 'custom': {
      const range: { from?: string; to?: string } = {};
      if (customFrom) range.from = new Date(`${customFrom}T00:00:00`).toISOString();
      if (customTo) {
        // The "to" day is included: stop at the start of the day after it.
        const end = new Date(`${customTo}T00:00:00`);
        end.setDate(end.getDate() + 1);
        range.to = end.toISOString();
      }
      return range;
    }
    default:
      return {};
  }
}

// ── Details ─────────────────────────────────────────────────────────────────

/** Metadata as label and value pairs, for the entry's details. */
export function metadataRows(
  metadata: Record<string, unknown> | undefined,
): Array<{ label: string; value: string }> {
  if (!metadata) return [];
  return Object.entries(metadata)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => ({
      label: humanise(key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()),
      value: metadataValue(value),
    }));
}

function metadataValue(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value) && value.every((item) => typeof item !== 'object' || item === null)) {
    return value.join(', ');
  }
  return JSON.stringify(value, null, 2);
}

// ── Export ──────────────────────────────────────────────────────────────────

/**
 * One CSV cell. Always quoted. A value a spreadsheet would run as a formula
 * (it starts with =, +, - or @) is prefixed with an apostrophe, because
 * summaries carry text people typed, such as an article's title.
 */
function csvCell(value: string | undefined): string {
  const text = value ?? '';
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

const CSV_HEADERS = [
  'Date',
  'Time',
  'Timestamp (UTC)',
  'Person',
  'Role',
  'Category',
  'Severity',
  'Summary',
  'Action',
  'Record type',
  'Record ID',
  'Request ID',
];

/** The audit entries as CSV, newest first (as shown). */
export function auditEntriesToCsv(entries: AdminAuditEntry[]): string {
  const rows = entries.map((entry) =>
    [
      formatAuditDate(entry.timestamp),
      formatOr(entry.timestamp, 'HH:mm:ss', ''),
      entry.timestamp,
      actorLabel(entry),
      roleLabel(entry.actorRole),
      categoryLabel(entry.category),
      SEVERITY_LABEL[entry.severity] ?? entry.severity,
      entry.summary,
      entry.action,
      entry.entityType,
      entry.entityId,
      entry.requestId,
    ]
      .map(csvCell)
      .join(','),
  );
  return [CSV_HEADERS.map(csvCell).join(','), ...rows].join('\n');
}
