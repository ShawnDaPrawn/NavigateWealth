/**
 * Shared model for the client overview PDF: the jsPDF/jsPDF-AutoTable typing
 * workarounds, brand colours, and the small formatting helpers used by every
 * section renderer.
 */

import { jsPDF } from 'npm:jspdf';
import autoTableMod from 'npm:jspdf-autotable';
// Cast to callable — npm type resolution exposes module type, not the function signature
export const autoTable = autoTableMod as unknown as (
  doc: jsPDF,
  options: Record<string, unknown>,
) => void;

/**
 * Minimal type for jsPDF-AutoTable's didParseCell hook callback data.
 * The library does not export a usable type — this covers the properties
 * we read and write.
 *
 * // WORKAROUND: jsPDF-AutoTable does not export hook types (v3.x)
 */
export interface AutoTableHookData {
  section: string;
  column: { index: number };
  row: { index: number };
  cell: {
    raw: unknown;
    styles: Record<string, unknown>;
  };
  [key: string]: unknown;
}

/**
 * Typed accessor for the jsPDF instance extended by jsPDF-AutoTable.
 * // WORKAROUND: jsPDF-AutoTable augments the doc object at runtime
 */
export interface JsPDFWithAutoTable extends jsPDF {
  lastAutoTable: { finalY: number };
}

// The payload is described once, for the app that sends it and for this printer.
export type { ClientOverviewReportData } from '../../../shared/client-overview/reportData.ts';

// ── Brand colours ───────────────────────────────────────────────────────

export const BRAND = {
  primary: [109, 40, 217] as [number, number, number], // #6d28d9 — Navigate Wealth purple
  dark: [30, 27, 75] as [number, number, number], // #1e1b4b
  ink: [13, 22, 38] as [number, number, number], // #0d1626 — the logo's ink
  text: [17, 24, 39] as [number, number, number], // gray-900
  muted: [107, 114, 128] as [number, number, number], // gray-500
  lightBg: [249, 250, 251] as [number, number, number], // gray-50
  white: [255, 255, 255] as [number, number, number],
  green: [22, 163, 74] as [number, number, number],
  amber: [217, 119, 6] as [number, number, number],
  red: [220, 38, 38] as [number, number, number],
};

// ── Formatting helpers ──────────────────────────────────────────────────

export const fmt = (n: number): string => {
  if (isNaN(n)) return 'R 0';
  return `R ${n.toLocaleString('en-ZA', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
};

export const pct = (n: number): string => `${n.toFixed(1)}%`;

/** What the report says of a detail the client's record does not hold. */
export const NOT_RECORDED = 'Not recorded';

/** An amount or a share the client gave us, which the record holds as 0 when nobody has. */
export const recorded = (n: number, text: string = fmt(n)): string => (n > 0 ? text : NOT_RECORDED);

export const fmtDate = (d: string | undefined): string => {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '-';
  return dt.toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const capitalize = (s: string | undefined): string => {
  if (!s) return '-';
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const statusLabel = (s: string): string => {
  const map: Record<string, string> = {
    published: 'Published',
    draft: 'Draft',
    client_draft: 'Client draft',
    submitted: 'Review queue',
    not_started: 'Not started',
    error: 'Could not be read',
    good: 'Adequate',
    caution: 'Review',
    gap: 'Shortfall',
    'no-data': 'No data',
    none: 'N/A',
  };
  return map[s] || capitalize(s);
};

export const priorityLabel = (p: string): string => {
  const map: Record<string, string> = {
    urgent: 'URGENT',
    attention: 'ATTENTION',
    recommended: 'RECOMMENDED',
  };
  return map[p] || p.toUpperCase();
};
