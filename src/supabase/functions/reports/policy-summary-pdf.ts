/**
 * The policy summary as an A4 landscape PDF (design Report-1 and Report-2):
 * page 1 is the overview and every policy on record; page 2 is risk
 * planning, personal cover against the needs analysis and business cover
 * apart. Every page carries the firm's line and its page number.
 *
 * @module reports/policy-summary-pdf
 */
import { jsPDF } from 'npm:jspdf';
import autoTableMod from 'npm:jspdf-autotable';
import { BRAND_LOGO_LIGHT_PNG } from '../../../shared/brand/brandLogoPng.ts';
import {
  RISK_BENEFITS,
  type PolicySummary,
  type RiskBenefit,
  type RiskRow,
  type RiskTotals,
} from './policy-summary-model.ts';

const autoTable = autoTableMod as unknown as (doc: jsPDF, options: Record<string, unknown>) => void;

type Rgb = [number, number, number];
const INK: Rgb = [13, 22, 38];
const TEXT_2: Rgb = [71, 85, 105];
const TEXT_3: Rgb = [107, 114, 128];
const LINE: Rgb = [226, 232, 240];
const SOFT: Rgb = [248, 250, 252];
const VIOLET: Rgb = [109, 40, 217];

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
/** The word after the overview's "Cover / value" amount. */
const COVER_OR_VALUE_LABEL = { life: 'life', value: 'value', maturity: 'at maturity' } as const;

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

const BENEFIT_LABELS: Record<RiskBenefit, string> = {
  life: 'Life cover',
  severeIllness: 'Severe illness',
  disability: 'Capital disability',
  incomeProtection: 'Income protection',
};

const coverText = (benefit: RiskBenefit, amount: number | null) =>
  amount === null || amount === 0
    ? '–'
    : benefit === 'incomeProtection'
      ? `${rand(amount)} pm`
      : rand(amount);

const MARGIN = 14;

interface Page {
  doc: jsPDF;
  width: number;
  height: number;
}

function heading(page: Page, summary: PolicySummary, title: string, subtitle: string): number {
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

const tableStyles = {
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

function lastTableEnd(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;
}

function overviewPage(page: Page, summary: PolicySummary) {
  const { doc, width } = page;
  const logoH = 6;
  doc.addImage(
    `data:image/png;base64,${BRAND_LOGO_LIGHT_PNG.base64}`,
    'PNG',
    MARGIN,
    10,
    (BRAND_LOGO_LIGHT_PNG.width / BRAND_LOGO_LIGHT_PNG.height) * logoH,
    logoH,
  );
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...INK);
  doc.text('Policy summary', MARGIN, 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...TEXT_2);
  doc.text(`Values as at ${longDay(summary.asAt)}`, MARGIN, 34);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...INK);
  doc.text(summary.client.name, width - MARGIN, 22, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT_2);
  const ids = [
    summary.client.clientNumber && `Client ${summary.client.clientNumber}`,
    summary.client.email,
  ]
    .filter(Boolean)
    .join(' · ');
  if (ids) doc.text(ids, width - MARGIN, 28, { align: 'right' });
  doc.text(`Adviser: ${summary.client.adviserName || 'Not assigned'}`, width - MARGIN, 34, {
    align: 'right',
  });

  const o = summary.overview;
  const tiles: Array<[string, string]> = [
    ['Policies on record', String(o.policies)],
    ['Providers', String(o.providers)],
    ['Monthly premiums and contributions', rand(o.monthlyPremiums, true)],
    ['Life cover', rand(o.cover.life)],
    ['Severe illness', rand(o.cover.severeIllness)],
    ['Capital disability', rand(o.cover.disability)],
    ['Income protection', `${rand(o.cover.incomeProtection)} pm`],
    ['Business cover', rand(o.businessCover)],
    ['Retirement savings', rand(o.retirementSavings, true)],
    ['Investments', rand(o.investments, true)],
  ];
  const perRow = 5;
  const gap = 3;
  const tileW = (width - MARGIN * 2 - gap * (perRow - 1)) / perRow;
  const tileH = 15;
  tiles.forEach(([label, value], index) => {
    const x = MARGIN + (index % perRow) * (tileW + gap);
    const y = 42 + Math.floor(index / perRow) * (tileH + gap);
    doc.setDrawColor(...LINE);
    doc.setFillColor(...SOFT);
    doc.roundedRect(x, y, tileW, tileH, 1.5, 1.5, 'FD');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_3);
    doc.text(label, x + 3, y + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...INK);
    doc.text(value, x + 3, y + 11.5);
    doc.setFont('helvetica', 'normal');
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text('All policies', MARGIN, 84);
  autoTable(doc, {
    ...tableStyles,
    startY: 87,
    head: [
      [
        'Section',
        'Provider',
        'Purpose',
        'Product',
        'Policy number',
        'Inception',
        'Cover or value',
        'Premium',
      ],
    ],
    body: summary.policies.map((row) => [
      row.section,
      row.provider || '–',
      row.purpose || '–',
      row.product || '–',
      row.policyNumber || '–',
      shortDay(row.inception),
      row.coverOrValue
        ? `${rand(row.coverOrValue.amount, row.coverOrValue.kind !== 'life')} ${COVER_OR_VALUE_LABEL[row.coverOrValue.kind]}`
        : '–',
      row.premium === null ? '–' : rand(row.premium, true),
    ]),
    foot: [['Total', '', '', '', '', '', '', `${rand(o.monthlyPremiums, true)} pm`]],
    columnStyles: { 6: { halign: 'right' }, 7: { halign: 'right' } },
    didParseCell: (data: {
      section: string;
      column: { index: number };
      cell: { styles: Record<string, unknown> };
    }) => {
      if (data.section !== 'body' && data.column.index >= 6) data.cell.styles.halign = 'right';
    },
  });
  if (summary.policies.length === 0) {
    doc.setFontSize(9);
    doc.setTextColor(...TEXT_2);
    doc.text('No policies on record.', MARGIN, lastTableEnd(doc) + 6);
  }
}

function riskRows(rows: RiskRow[]): string[][] {
  return rows.map((row) => [
    [row.provider, row.policyNumber].filter(Boolean).join(' · ') || '–',
    ...RISK_BENEFITS.map((benefit) => coverText(benefit, row.cover[benefit])),
    row.premium === null ? '–' : `${rand(row.premium, true)} pm`,
  ]);
}

const totalsRow = (label: string, totals: RiskTotals): string[] => [
  label,
  ...RISK_BENEFITS.map((benefit) => coverText(benefit, totals[benefit])),
  `${rand(totals.premium, true)} pm`,
];

function differenceText(benefit: RiskBenefit, difference: number | null): string {
  if (difference === null) return '–';
  if (difference === 0) return 'Met';
  const amount = benefit === 'incomeProtection' ? `${rand(difference)} pm` : rand(difference);
  return `${amount} ${difference < 0 ? 'short' : 'over'}`;
}

function riskPage(page: Page, summary: PolicySummary) {
  const { doc } = page;
  let y = heading(
    page,
    summary,
    'Risk planning',
    'Life insurance, disability cover and income protection',
  );
  const head = [['Policy', ...RISK_BENEFITS.map((benefit) => BENEFIT_LABELS[benefit]), 'Premium']];
  // Fixed widths, so the personal and business tables line up.
  const benefitWidth = (page.width - MARGIN * 2 - 95) / 5;
  const right = {
    0: { cellWidth: 95 },
    ...Object.fromEntries(
      [1, 2, 3, 4, 5].map((index) => [index, { halign: 'right', cellWidth: benefitWidth }]),
    ),
  };
  const { risk } = summary;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text('Personal cover', MARGIN, y + 4);
  const body = riskRows(risk.personal);
  if (body.length === 0) body.push(['No personal risk policies on record', '', '', '', '', '']);
  const foot = [totalsRow('Total personal cover', risk.personalTotals)];
  if (risk.needs) {
    foot.push([
      `Against your needs analysis of ${shortDay(risk.needs.publishedAt)}`,
      '',
      '',
      '',
      '',
      '',
    ]);
    foot.push([
      'Need',
      ...RISK_BENEFITS.map((benefit) => coverText(benefit, risk.needs!.need[benefit])),
      '',
    ]);
    foot.push([
      'Shortfall or surplus',
      ...RISK_BENEFITS.map((benefit) => differenceText(benefit, risk.needs!.difference[benefit])),
      '',
    ]);
  } else {
    foot.push(['No published needs analysis to compare with', '', '', '', '', '']);
  }
  autoTable(doc, {
    ...tableStyles,
    startY: y + 7,
    head,
    body,
    foot,
    showFoot: 'lastPage',
    columnStyles: right,
    didParseCell: (data: {
      section: string;
      row: { index: number };
      column: { index: number };
      cell: { raw: unknown; styles: Record<string, unknown> };
    }) => {
      if (data.section !== 'body' && data.column.index > 0) data.cell.styles.halign = 'right';
      if (data.section === 'foot' && data.row.index > 0) {
        data.cell.styles.fillColor = [255, 255, 255];
        data.cell.styles.fontStyle = data.row.index === 1 ? 'italic' : 'normal';
        if (typeof data.cell.raw === 'string' && data.cell.raw.endsWith(' short')) {
          data.cell.styles.textColor = [185, 28, 28];
        }
      }
    },
  });
  y = lastTableEnd(doc) + 10;

  if (risk.business.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...INK);
    doc.text('Business cover, not counted against your personal needs', MARGIN, y);
    autoTable(doc, {
      ...tableStyles,
      startY: y + 3,
      head,
      body: risk.business.map((row) => {
        const cells = riskRows([row])[0];
        cells[0] = [row.provider, row.policyNumber, row.purpose].filter(Boolean).join(' · ');
        return cells;
      }),
      foot: [totalsRow('Total business cover', risk.businessTotals)],
      columnStyles: right,
      didParseCell: (data: {
        section: string;
        column: { index: number };
        cell: { styles: Record<string, unknown> };
      }) => {
        if (data.section !== 'body' && data.column.index > 0) data.cell.styles.halign = 'right';
      },
    });
  }
}

function footers(page: Page) {
  const { doc, width, height } = page;
  const pages = doc.getNumberOfPages();
  for (let index = 1; index <= pages; index++) {
    doc.setPage(index);
    doc.setDrawColor(...LINE);
    doc.line(MARGIN, height - 12, width - MARGIN, height - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_3);
    doc.text(FIRM_LINE, MARGIN, height - 7);
    doc.text(`Page ${index} of ${pages}`, width - MARGIN, height - 7, { align: 'right' });
  }
}

/** The summary as PDF bytes. */
export function renderPolicySummaryPdf(summary: PolicySummary): Uint8Array<ArrayBuffer> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setProperties({
    title: `Policy summary, ${summary.client.name}`,
    creator: 'Navigate Wealth',
  });
  const page: Page = {
    doc,
    width: doc.internal.pageSize.getWidth(),
    height: doc.internal.pageSize.getHeight(),
  };
  doc.setDrawColor(...VIOLET);
  overviewPage(page, summary);
  doc.addPage();
  riskPage(page, summary);
  footers(page);
  return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
}
