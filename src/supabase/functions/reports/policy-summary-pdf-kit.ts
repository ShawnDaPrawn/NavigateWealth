/**
 * What every page of the policy summary PDF draws with: the colours, the
 * firm's line, money and date formats, the running head and table styles.
 *
 * @module reports/policy-summary-pdf-kit
 */
import type { jsPDF } from 'npm:jspdf';
import autoTableMod from 'npm:jspdf-autotable';
import type { PolicySummary } from './policy-summary-model.ts';

export const autoTable = autoTableMod as unknown as (
  doc: jsPDF,
  options: Record<string, unknown>,
) => void;

export type Rgb = [number, number, number];
export const INK: Rgb = [13, 22, 38];
export const TEXT_2: Rgb = [71, 85, 105];
export const TEXT_3: Rgb = [107, 114, 128];
export const LINE: Rgb = [226, 232, 240];
export const SOFT: Rgb = [248, 250, 252];
export const VIOLET: Rgb = [109, 40, 217];

/** The firm's line, as the design prints it on every page. */
export const FIRM_LINE =
  'Navigate Wealth is a trading name of Wealthfront (Pty) Ltd, an authorised financial services provider, FSP 54606.';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const groups = (whole: string) => whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** "R 5 488 289", or with cents "R 8 438.00". Negative amounts print without a sign. */
export function rand(amount: number, cents = false): string {
  const fixed = Math.abs(amount).toFixed(cents ? 2 : 0);
  const [whole, part] = fixed.split('.');
  return `R ${groups(whole)}${part ? `.${part}` : ''}`;
}

function parseDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) return new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** "05 Jul 2026"; text that is not a date is printed as it is. */
export function shortDay(value: string): string {
  if (!value) return '–';
  const day = parseDay(value);
  if (!day) return value;
  return `${String(day.getUTCDate()).padStart(2, '0')} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

/** "12 December 2026". */
export function longDay(value: string): string {
  const day = parseDay(value);
  if (!day) return value;
  return `${day.getUTCDate()} ${MONTHS_LONG[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

export const MARGIN = 14;

export interface Page {
  doc: jsPDF;
  width: number;
  height: number;
}

export function heading(
  page: Page,
  summary: PolicySummary,
  title: string,
  subtitle: string,
): number {
  const { doc } = page;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT_3);
  const ref = [summary.client.name, summary.client.clientNumber].filter(Boolean).join(' · ');
  doc.text(`Policy summary · ${ref}`, MARGIN, 12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...INK);
  doc.text(title, MARGIN, 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...TEXT_2);
  doc.text(subtitle, MARGIN, 30);
  return 36;
}

export const tableStyles = {
  theme: 'plain',
  styles: {
    font: 'helvetica',
    fontSize: 8.5,
    textColor: INK,
    cellPadding: { top: 2, bottom: 2, left: 2, right: 2 },
  },
  headStyles: { fontStyle: 'bold', textColor: TEXT_3, fontSize: 7.5, fillColor: SOFT },
  footStyles: { fontStyle: 'bold', textColor: INK, fillColor: SOFT },
  margin: { left: MARGIN, right: MARGIN },
};

/** Tighter rows, for the schedules and the proceeds, so each page holds what the design shows. */
export const compactStyles = {
  ...tableStyles,
  styles: {
    ...tableStyles.styles,
    cellPadding: { top: 1.3, bottom: 1.3, left: 2, right: 2 },
  },
};

export function lastTableEnd(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;
}
