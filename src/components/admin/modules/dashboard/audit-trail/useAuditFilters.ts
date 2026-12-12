/**
 * The audit trail's filters, kept in the address bar so reload, Back and a
 * pasted link land on the same entries (design system: "The address bar").
 *
 * `useUrlState` covers one enumerated value; the audit trail also has free
 * text (the search, a person's id, two dates) and a page number, and changing
 * any filter must return to page 1 in the same address change.
 */

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { AuditActionCategory, AuditSeverity } from '../types';
import {
  AUDIT_CATEGORIES,
  AUDIT_PERIODS,
  AUDIT_SEVERITIES,
  cleanDate,
  type AuditPeriod,
} from './auditTrail';

export interface AuditFilterState {
  search: string;
  person: string;
  category: AuditActionCategory | 'all';
  severity: AuditSeverity | 'all';
  period: AuditPeriod;
  /** `yyyy-MM-dd`, used when the period is custom. */
  from: string;
  to: string;
  /** 1-based. */
  page: number;
}

/**
 * Address parameters. `when` rather than `period`: the dashboard home keeps
 * its own `period` in the same address.
 */
const KEYS = {
  search: 'q',
  person: 'person',
  category: 'category',
  severity: 'severity',
  period: 'when',
  from: 'from',
  to: 'to',
  page: 'page',
} as const;

/** Every address parameter the audit trail owns, cleared when leaving it. */
export const AUDIT_FILTER_PARAMS: readonly string[] = Object.values(KEYS);

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function readFilters(params: URLSearchParams): AuditFilterState {
  const page = Number.parseInt(params.get(KEYS.page) ?? '', 10);
  return {
    search: params.get(KEYS.search) ?? '',
    person: params.get(KEYS.person) ?? '',
    category: oneOf<AuditActionCategory | 'all'>(
      params.get(KEYS.category),
      ['all', ...AUDIT_CATEGORIES],
      'all',
    ),
    severity: oneOf<AuditSeverity | 'all'>(
      params.get(KEYS.severity),
      ['all', ...AUDIT_SEVERITIES],
      'all',
    ),
    period: oneOf<AuditPeriod>(params.get(KEYS.period), AUDIT_PERIODS, 'all'),
    from: cleanDate(params.get(KEYS.from)),
    to: cleanDate(params.get(KEYS.to)),
    page: Number.isFinite(page) && page > 1 ? page : 1,
  };
}

const DEFAULTS: AuditFilterState = {
  search: '',
  person: '',
  category: 'all',
  severity: 'all',
  period: 'all',
  from: '',
  to: '',
  page: 1,
};

export function useAuditFilters(): {
  filters: AuditFilterState;
  /** Change some filters. Anything but a page change returns to page 1. */
  update: (patch: Partial<AuditFilterState>) => void;
  clear: () => void;
  hasActiveFilters: boolean;
} {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => readFilters(searchParams), [searchParams]);

  const update = useCallback(
    (patch: Partial<AuditFilterState>) => {
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          const next = { ...readFilters(params), ...patch };
          if (!('page' in patch)) next.page = 1;
          // Dates only mean something for a custom period.
          if (next.period !== 'custom') {
            next.from = '';
            next.to = '';
          }
          for (const field of Object.keys(KEYS) as Array<keyof AuditFilterState>) {
            const value = String(next[field]).trim();
            if (value === String(DEFAULTS[field])) params.delete(KEYS[field]);
            else params.set(KEYS[field], value);
          }
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const clear = useCallback(() => update({ ...DEFAULTS }), [update]);

  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.person !== '' ||
    filters.category !== 'all' ||
    filters.severity !== 'all' ||
    filters.period !== 'all';

  return { filters, update, clear, hasActiveFilters };
}
