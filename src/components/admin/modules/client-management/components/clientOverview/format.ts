/**
 * Formatting and date arithmetic for the client overview.
 *
 * Split out of `clientOverviewUtils.ts` (1,650 lines), itself an earlier
 * extraction from `ClientOverviewTab.tsx`. Pure functions — no React, no
 * hooks, no I/O.
 */
import { PROVINCE_OPTIONS, answerLabel } from '@/shared/client-profile';
import type { ProfileData } from '../../types';

// ── Formatting helpers ───────────────────────────────────────────────────

/** Whole rands, as "R 1 250". A figure that is not there reads "R 0". */
export const fmt = (n: number | undefined | null): string =>
  // `|| 0` also takes the sign off a rounded "-0".
  `R ${(Math.round(Number(n ?? 0)) || 0).toLocaleString('en-ZA')}`;

/** The same, with "R" held to its amount by a no-break space. */
export const money = (n: number | undefined | null): string => fmt(n).replace('R ', 'R\u00a0');

export const pct = (n: number): string => `${n.toFixed(1)}%`;

/** Compact currency for pillar cards: R 1.2m / R 450k / R 5 000 */
export const fmtCompact = (n: number | undefined | null): string => {
  if (n === undefined || n === null || isNaN(Number(n))) return 'R 0';
  const v = Number(n);
  if (Math.abs(v) >= 1_000_000) return `R ${(v / 1_000_000).toFixed(1)}m`;
  if (Math.abs(v) >= 100_000) return `R ${(v / 1_000).toFixed(0)}k`;
  return fmt(v);
};

export const calcAge = (dob: string | undefined): number | null => {
  if (!dob) return null;
  const birth = new Date(dob);
  if (isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age;
};

export const fmtDate = (d: string | undefined): string => {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '-';
  return dt.toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const fmtDateTime = (d: string | undefined): string => {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '-';
  return dt.toLocaleDateString('en-ZA', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

// ── Date math ──────────────────────────────────────────────────────────────

/** Add months to a date string, return ISO string */
export const addMonths = (d: string, months: number): string => {
  const dt = new Date(d);
  dt.setMonth(dt.getMonth() + months);
  return dt.toISOString();
};

/** Is the date in the past? */
export const isPast = (d: string): boolean => new Date(d).getTime() < Date.now();

/** The next anniversary of a date, today included. The start date itself is not one. */
export const nextAnniversary = (isoDate: string): Date | null => {
  const d = new Date(isoDate);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const year = Math.max(now.getFullYear(), d.getFullYear() + 1);
  const candidate = new Date(year, d.getMonth(), d.getDate());
  if (candidate.getTime() < today.getTime()) {
    candidate.setFullYear(year + 1);
  }
  return candidate;
};

/** Days between two dates */
export const daysBetween = (a: Date, b: Date): number =>
  Math.ceil((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));

export const addressLine = (p: ProfileData | undefined): string => {
  if (!p) return '-';
  const parts = [
    p.residentialAddressLine1,
    p.residentialSuburb,
    p.residentialCity,
    answerLabel(PROVINCE_OPTIONS, p.residentialProvince),
    p.residentialPostalCode,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : '-';
};
