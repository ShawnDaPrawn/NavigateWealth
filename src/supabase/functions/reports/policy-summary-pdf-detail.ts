/**
 * Pages 3 to 5 of the policy summary PDF (design Report-3, -4 and -5): each
 * risk policy's schedule; the retirement and investment policies with their
 * beneficiaries and goals; and the estate page, with the wills, where each
 * policy pays on death and the important information the owner approved
 * (printed as the design words it, §23.1).
 *
 * @module reports/policy-summary-pdf-detail
 */
import type { PolicySummary, SummaryWill } from './policy-summary-model.ts';
import type {
  PolicySummaryDetail,
  RiskSchedule,
  SavingsRow,
  SavingsSection,
} from './policy-summary-detail.ts';
import {
  INK,
  LINE,
  MARGIN,
  SOFT,
  TEXT_2,
  TEXT_3,
  autoTable,
  compactStyles,
  heading,
  lastTableEnd,
  longDay,
  rand,
  shortDay,
  tableStyles,
  type Page,
} from './policy-summary-pdf-kit.ts';

/** The estate page's closing text, as the owner approved it from the design. */
export function importantInformation(asAt: string): string[] {
  return [
    `This summary shows the policies Navigate Wealth has on record for you on ${longDay(asAt)}. It is not a policy contract. Where it differs from a provider's policy schedule, the schedule applies.`,
    'Proceeds paid to a nominated beneficiary do not pass through your estate. Proceeds paid to your estate are distributed under your will.',
    'Business cover pays the business or your co-shareholders under the agreement it funds. It is not available to your family or your estate.',
    "A retirement fund's trustees decide who receives a death benefit, under section 37C of the Pension Funds Act. Your nomination guides them and does not bind them.",
  ];
}

const NO_BENEFICIARY = 'No beneficiary on record';
/** Room kept above the footer. */
const BOTTOM = 20;

const shareText = (share: number | null) =>
  share === null ? '–' : `${Number.isInteger(share) ? share : share.toFixed(2)}%`;
const money = (amount: number | null, cents = true) =>
  amount === null ? '–' : rand(amount, cents);
const monthly = (amount: number | null) => (amount === null ? '–' : `${rand(amount, true)} pm`);

function sectionTitle(page: Page, title: string, subtitle: string, y: number): number {
  const { doc } = page;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...INK);
  doc.text(title, MARGIN, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT_2);
  doc.text(subtitle, MARGIN, y + 5);
  return y + 8;
}

const rightFrom = (index: number) => ({
  didParseCell: (data: {
    column: { index: number };
    cell: { styles: Record<string, unknown> };
  }) => {
    if (data.column.index >= index) data.cell.styles.halign = 'right';
  },
});

/* ---------- page 3: risk policy schedules ---------- */

const NOTE_LINE = 4;

/** The notes, wrapped to the width they print at. */
function noteLines(page: Page, schedule: RiskSchedule): string[] {
  page.doc.setFont('helvetica', 'normal');
  page.doc.setFontSize(8.5);
  return page.doc.splitTextToSize(
    schedule.notes || 'None',
    page.width - MARGIN * 2 - 16,
  ) as string[];
}

/** The height a schedule needs: its tables, then every line of its notes. */
function scheduleHeight(page: Page, schedule: RiskSchedule): number {
  const rows = Math.max(schedule.benefits.length, schedule.beneficiaries.length, 1);
  return 26 + rows * 5.6 + noteLines(page, schedule).length * NOTE_LINE;
}

/**
 * One risk policy's schedule. Notes longer than the page carry on to the next
 * one (`nextPage` draws its heading and says where to go on), so no term is
 * ever printed through the footer or left off.
 */
function drawSchedule(
  page: Page,
  schedule: RiskSchedule,
  y: number,
  nextPage: () => number,
): number {
  const { doc, width, height } = page;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text(
    [schedule.provider, schedule.purpose || 'Personal'].filter(Boolean).join(' · '),
    MARGIN,
    y,
  );
  doc.text(`Premium ${monthly(schedule.premium)}`, width - MARGIN, y, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_2);
  const meta = [
    schedule.policyNumber && `Policy ${schedule.policyNumber}`,
    schedule.inception && `Inception ${shortDay(schedule.inception)}`,
    schedule.updatedFromProvider &&
      `Updated from the provider on ${shortDay(schedule.updatedFromProvider)}`,
  ].filter(Boolean);
  if (meta.length) doc.text(meta.join(' · '), MARGIN, y + 4.5);

  const gap = 8;
  const half = (width - MARGIN * 2 - gap) / 2;
  autoTable(doc, {
    ...compactStyles,
    startY: y + 7,
    margin: { left: MARGIN, right: MARGIN + half + gap },
    head: [['Benefit', 'Cover', 'Terms']],
    body: schedule.benefits.length
      ? schedule.benefits.map((benefit) => [
          benefit.label,
          benefit.monthly ? monthly(benefit.amount).replace('.00 pm', ' pm') : rand(benefit.amount),
          benefit.terms || '',
        ])
      : [['No benefits on record', '', '']],
    columnStyles: { 1: { halign: 'right' } },
  });
  const leftEnd = lastTableEnd(doc);
  const beneficiaryRows = schedule.beneficiaries.length
    ? schedule.beneficiaries.map((row) => [
        row.name || '–',
        row.relationship || '–',
        shareText(row.share),
      ])
    : [[schedule.beneficiaryText || NO_BENEFICIARY, '', '']];
  autoTable(doc, {
    ...compactStyles,
    startY: y + 7,
    margin: { left: MARGIN + half + gap, right: MARGIN },
    head: [[schedule.business ? 'Paid to' : 'Beneficiary', 'Relationship', 'Share']],
    body: beneficiaryRows,
    columnStyles: { 2: { halign: 'right' } },
    ...rightFrom(2),
  });
  let end = Math.max(leftEnd, lastTableEnd(doc)) + 3;
  if (end + 2 > height - BOTTOM) end = nextPage() - 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT_3);
  doc.text('Notes', MARGIN, end + 2);
  const notes = noteLines(page, schedule);
  doc.setTextColor(...INK);
  let lineY = end + 2;
  for (const line of notes) {
    if (lineY > height - BOTTOM) {
      lineY = nextPage();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...INK);
    }
    doc.text(line, MARGIN + 16, lineY);
    lineY += NOTE_LINE;
  }
  end = lineY + 1;
  doc.setDrawColor(...LINE);
  doc.line(MARGIN, end, width - MARGIN, end);
  return end + 6;
}

function schedulesPages(page: Page, summary: PolicySummary, detail: PolicySummaryDetail) {
  const { doc, height } = page;
  let y = heading(page, summary, 'Risk planning', 'Policy schedules') + 4;
  if (detail.schedules.length === 0) {
    doc.setFontSize(9);
    doc.setTextColor(...TEXT_2);
    doc.text('No risk policies on record.', MARGIN, y);
    return;
  }
  const continued = () => {
    doc.addPage();
    return heading(page, summary, 'Risk planning', 'Policy schedules, continued') + 4;
  };
  for (const schedule of detail.schedules) {
    if (y + scheduleHeight(page, schedule) > height - BOTTOM && y > 50) y = continued();
    y = drawSchedule(page, schedule, y, continued);
  }
}

/* ---------- page 4: retirement and investments ---------- */

function beneficiaryTable(page: Page, rows: SavingsRow[], y: number, nominated: boolean): number {
  const body: string[][] = [];
  for (const row of rows) {
    const label = [row.provider, row.policyNumber].filter(Boolean).join(' · ') || '–';
    if (row.beneficiaries.length === 0) {
      body.push([label, row.beneficiaryText || NO_BENEFICIARY, '', '']);
      continue;
    }
    row.beneficiaries.forEach((beneficiary) =>
      body.push([
        label,
        beneficiary.name || '–',
        beneficiary.relationship || '–',
        shareText(beneficiary.share),
      ]),
    );
  }
  autoTable(page.doc, {
    ...tableStyles,
    startY: y,
    head: [
      ['Policy', nominated ? 'Nominated beneficiary' : 'Beneficiary', 'Relationship', 'Share'],
    ],
    body,
    columnStyles: { 3: { halign: 'right' } },
    ...rightFrom(3),
  });
  return lastTableEnd(page.doc) + 10;
}

function savingsBlock(
  page: Page,
  section: SavingsSection,
  y: number,
  kind: 'retirement' | 'investments',
): number {
  const { doc } = page;
  if (section.rows.length === 0) {
    doc.setFontSize(9);
    doc.setTextColor(...TEXT_2);
    doc.text(
      kind === 'retirement' ? 'No retirement policies on record.' : 'No investments on record.',
      MARGIN,
      y + 2,
    );
    return y + 12;
  }
  const lead = (row: SavingsRow) => [
    row.provider || '–',
    row.product || '–',
    row.policyNumber || '–',
    shortDay(row.inception),
    row.value === null && row.maturity !== null
      ? `${rand(row.maturity, true)} at maturity`
      : row.value === null && row.income !== null
        ? `${rand(row.income, true)} pm income`
        : money(row.value),
    monthly(row.contribution),
  ];
  const { totals } = section;
  autoTable(doc, {
    ...tableStyles,
    startY: y,
    head: [
      kind === 'retirement'
        ? [
            'Provider',
            'Product',
            'Policy number',
            'Inception',
            'Fund value',
            'Contribution',
            'Retirement age',
            'Projected at retirement',
          ]
        : [
            'Provider',
            'Product',
            'Policy number',
            'Inception',
            'Current value',
            'Contribution',
            'Linked goal',
            'Goal status',
          ],
    ],
    body: section.rows.map((row) =>
      kind === 'retirement'
        ? [...lead(row), row.retirementAge || '–', money(row.projected, false)]
        : [...lead(row), row.goal?.name ?? '–', row.goal?.status ?? '–'],
    ),
    foot: [
      kind === 'retirement'
        ? [
            'Total',
            '',
            '',
            '',
            money(totals.value),
            monthly(totals.contribution),
            '',
            totals.projected ? rand(totals.projected) : '',
          ]
        : ['Total', '', '', '', money(totals.value), monthly(totals.contribution), '', ''],
    ],
    columnStyles:
      kind === 'retirement'
        ? {
            4: { halign: 'right' },
            5: { halign: 'right' },
            6: { halign: 'right' },
            7: { halign: 'right' },
          }
        : { 4: { halign: 'right' }, 5: { halign: 'right' } },
    didParseCell: (data: {
      section: string;
      column: { index: number };
      cell: { styles: Record<string, unknown> };
    }) => {
      const right =
        kind === 'retirement' ? data.column.index >= 4 : [4, 5].includes(data.column.index);
      if (data.section !== 'body' && right) data.cell.styles.halign = 'right';
    },
  });
  return beneficiaryTable(page, section.rows, lastTableEnd(doc) + 5, kind === 'retirement');
}

function savingsPage(page: Page, summary: PolicySummary, detail: PolicySummaryDetail) {
  const { doc, height } = page;
  let y = heading(
    page,
    summary,
    'Retirement planning',
    'Pension funds, retirement annuities and preservation funds',
  );
  y = savingsBlock(page, detail.retirement, y + 2, 'retirement');
  if (y + 40 > height - BOTTOM) {
    doc.addPage();
    y = heading(
      page,
      summary,
      'Investments',
      'Unit trusts, tax-free savings and offshore investments',
    );
    savingsBlock(page, detail.investments, y + 2, 'investments');
    return;
  }
  y = sectionTitle(
    page,
    'Investments',
    'Unit trusts, tax-free savings and offshore investments',
    y,
  );
  savingsBlock(page, detail.investments, y + 2, 'investments');
}

/* ---------- page 5: estate planning ---------- */

function willCard(
  page: Page,
  title: string,
  will: SummaryWill | null,
  x: number,
  y: number,
  w: number,
) {
  const { doc } = page;
  doc.setDrawColor(...LINE);
  doc.setFillColor(...SOFT);
  doc.roundedRect(x, y, w, 18, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXT_3);
  doc.text(title, x + 3, y + 5.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text(will ? will.state : 'Not drafted', x + 3, y + 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT_2);
  doc.text(will ? `${will.label} ${shortDay(will.day)}` : 'None on record', x + 3, y + 15.5);
}

function estatePage(page: Page, summary: PolicySummary, detail: PolicySummaryDetail) {
  const { doc, width, height } = page;
  const { estate } = detail;
  let y = heading(
    page,
    summary,
    'Estate planning',
    'Your will, and where each policy pays on death',
  );

  const gap = 3;
  const willW = (width - MARGIN * 2 - gap) / 2;
  willCard(page, 'Last will and testament', estate.wills.last, MARGIN, y, willW);
  willCard(page, 'Living will', estate.wills.living, MARGIN + willW + gap, y, willW);
  y += 22;

  const { totals } = estate;
  const tiles: Array<[string, string, string]> = [
    ['Paid to beneficiaries', rand(totals.beneficiary, true), 'Outside the estate'],
    ['Paid to the estate', rand(totals.estate, true), 'Under the will'],
    ['Business cover', rand(totals.business, true), estate.businessPurposes.join(', ') || 'None'],
    [
      NO_BENEFICIARY,
      rand(totals.none, true),
      `${estate.policyCounts.none} ${estate.policyCounts.none === 1 ? 'policy' : 'policies'}`,
    ],
  ];
  const tileW = (width - MARGIN * 2 - gap * 3) / 4;
  tiles.forEach(([label, value, note], index) => {
    const x = MARGIN + index * (tileW + gap);
    doc.setDrawColor(...LINE);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, tileW, 18, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_3);
    doc.text(label, x + 3, y + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...INK);
    doc.text(value, x + 3, y + 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...TEXT_2);
    doc.text(note, x + 3, y + 15.5);
  });
  y += 26;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text('Proceeds on death', MARGIN, y);
  autoTable(doc, {
    ...compactStyles,
    startY: y + 3,
    head: [['Policy', 'Section', 'Purpose', 'Paid to', 'Share', 'Amount']],
    body: estate.proceeds.length
      ? estate.proceeds.map((row) => [
          row.policy || '–',
          row.section,
          row.purpose || '–',
          row.paidTo,
          shareText(row.share),
          rand(row.amount, true),
        ])
      : [['No policy pays on death on record', '', '', '', '', '']],
    foot: [['Total paid on death', '', '', '', '', rand(totals.all, true)]],
    columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' } },
    ...rightFrom(4),
  });
  y = lastTableEnd(doc) + 9;

  // Wrapped at the size it is printed in.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const paragraphs = importantInformation(summary.asAt).map(
    (paragraph) => doc.splitTextToSize(paragraph, width - MARGIN * 2) as string[],
  );
  const needed = 8 + paragraphs.reduce((sum, lines) => sum + lines.length * 4 + 2, 0);
  if (y + needed > height - BOTTOM) {
    doc.addPage();
    y = heading(page, summary, 'Estate planning', 'Important information');
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text('Important information', MARGIN, y);
  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_2);
  for (const lines of paragraphs) {
    doc.text(lines, MARGIN, y);
    y += lines.length * 4 + 2;
  }
}

/** Draws pages 3 to 5 after the overview and risk pages. */
export function detailPages(page: Page, summary: PolicySummary, detail: PolicySummaryDetail) {
  page.doc.addPage();
  schedulesPages(page, summary, detail);
  page.doc.addPage();
  savingsPage(page, summary, detail);
  page.doc.addPage();
  estatePage(page, summary, detail);
}
