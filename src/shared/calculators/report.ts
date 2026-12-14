/**
 * The printed report of a calculator: one layout for every calculator, built
 * from the same `CalculatorResult` the screen shows.
 *
 * It is the Navigator document look (navy ink, ivory paper, warm hairlines,
 * Newsreader for the title, Inter for everything else) and carries its own
 * stylesheet, so the admin theme never reaches it (GUIDELINES §8.1). The
 * markup is handed to the browser's print dialog: text stays selectable and
 * the browser breaks the pages, repeating table headings and the footer. The
 * page margins carry the page number and, after the first page, the report's
 * name; a short table is kept whole on one page.
 */
import interFontUrl from '../../site/fonts/inter-latin-wght-normal.woff2?url';
import newsreaderFontUrl from '../../site/fonts/newsreader-latin-standard-normal.woff2?url';
import { COMPANY } from '../../config/companyFacts';
import { BRAND_LOGO } from '../brand/brandLogo';
import {
  groupFields,
  visibleFields,
  type CalculatorDefinition,
  type CalculatorResult,
  type CalculatorValues,
} from './types';
import { escapeHtmlText, navigateWealthPdfDocumentTitle } from '../../utils/pdfPrintTitle';
import { formatCalculatorInput, formatCalculatorNumber } from './format';

export interface CalculatorReportInput {
  calculator: CalculatorDefinition<CalculatorValues>;
  values: CalculatorValues;
  result: CalculatorResult;
  /** Who the report is for; left off the report when empty. */
  subjectName: string;
  /** "10 Dec 2026". */
  preparedOn: string;
  logoUrl?: string;
  /**
   * A line printed under the date. The public calculators pass the general
   * information line their pages already carry; the admin's report has none.
   */
  notice?: string;
}

/**
 * The logo's address in full: the print window is a blank document, so a
 * path on its own would depend on the browser passing our address on to it.
 * The same rule as the admin's printed forms (`templates/formDocument.ts`).
 */
function reportLogoUrl(): string {
  const src = BRAND_LOGO.svg.light;
  if (typeof window === 'undefined' || !window.location?.origin) return src;
  if (!/^https?:/.test(window.location.origin)) return src;
  return window.location.origin + src;
}

const e = escapeHtmlText;

/** The regulatory line every Navigate Wealth document carries (FormPdfLayout). */
const FOOTER_TEXT = `${COMPANY.legalName}, trading as ${COMPANY.tradingName}, is an Authorised Financial Services Provider – FSP ${COMPANY.fspNumber}. Registration Number: ${COMPANY.registrationNumber}. Located at ${COMPANY.addressOneLine}. For inquiries, please contact us at Tel: (012) 667 2505.`;

/** A table this short is moved whole to the next page rather than split. */
const KEEP_TOGETHER_ROWS = 15;

/**
 * Text as a CSS string: every character that could end the string or the
 * stylesheet, and anything outside plain ASCII, is written as a hex escape.
 */
function cssString(text: string): string {
  const escaped = Array.from(text.replace(/\s+/g, ' '))
    .map((char) =>
      /[A-Za-z0-9 ,.()'-]/.test(char)
        ? char
        : `\\${(char.codePointAt(0) ?? 32).toString(16).toUpperCase()} `,
    )
    .join('');
  return `"${escaped}"`;
}

const reportCss = (runningTitle: string) => `
@font-face { font-family: 'NWR Inter'; font-weight: 100 900; font-display: block;
  src: url('${interFontUrl}') format('woff2-variations'), url('${interFontUrl}') format('woff2'); }
@font-face { font-family: 'NWR Newsreader'; font-weight: 200 800; font-display: block;
  src: url('${newsreaderFontUrl}') format('woff2-variations'), url('${newsreaderFontUrl}') format('woff2'); }
@page { size: A4; margin: 14mm 16mm 12mm;
  @top-left { content: ${cssString(runningTitle)}; font-family: 'NWR Inter', system-ui, sans-serif;
    font-size: 7pt; color: #5e6676; vertical-align: bottom; padding-bottom: 3mm; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font-family: 'NWR Inter', system-ui, sans-serif;
    font-size: 7pt; color: #5e6676; vertical-align: top; padding-top: 2mm; } }
@page :first { @top-left { content: none; } }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  --ink: #0d1626; --text: #2f3747; --muted: #5e6676; --line: #e2ddd3; --line-soft: #ece7de; --paper: #f6f4ef;
  font-family: 'NWR Inter', 'Inter Variable', system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 9.5pt; line-height: 1.55; color: var(--text); background: #fff;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.sheet { width: 100%; border-collapse: collapse; }
.sheet > tfoot > tr > td { height: 20mm; padding: 0; }
.sheet > tbody > tr > td { padding: 0; vertical-align: top; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8mm;
  padding-bottom: 4mm; border-bottom: 0.3mm solid var(--line); }
.head img { height: 6.5mm; width: auto; max-width: none; display: block; }
.head .firm { text-align: right; font-size: 7.4pt; line-height: 1.5; color: var(--muted); }
.head .firm b { color: var(--ink); font-weight: 600; }
h1 { font-family: 'NWR Newsreader', Georgia, 'Times New Roman', serif; font-weight: 500; font-size: 22pt;
  line-height: 1.15; letter-spacing: -0.015em; color: var(--ink); margin: 8mm 0 1.5mm; }
.meta { font-size: 8.4pt; color: var(--muted); margin: 0 0 6mm; }
.meta b { color: var(--ink); font-weight: 600; }
.notice { font-size: 8.4pt; color: var(--muted); margin: -4mm 0 6mm; }
.answer { background: var(--paper); border: 0.3mm solid var(--line); border-radius: 2mm;
  padding: 4.5mm 5mm; font-size: 10.5pt; line-height: 1.5; color: var(--ink); margin: 0 0 5mm; }
.figures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; margin: 0 0 6mm; }
.figure { border: 0.3mm solid var(--line); border-radius: 2mm; padding: 3.5mm 4mm; break-inside: avoid; }
.figure .k { font-size: 6.8pt; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.figure .v { font-size: 13.5pt; line-height: 1.25; color: var(--ink); font-variant-numeric: tabular-nums; margin-top: 1mm; }
.figure .m { font-size: 7.6pt; color: var(--muted); margin-top: 0.5mm; }
.figure.ok .v { color: #15803d; } .figure.warn .v { color: #92400e; } .figure.bad .v { color: #b91c1c; }
h2 { font-size: 10.5pt; font-weight: 600; color: var(--ink); margin: 6mm 0 2.5mm; break-after: avoid; }
table.data { width: 100%; border-collapse: collapse; font-size: 8.6pt; font-variant-numeric: tabular-nums; }
table.data thead { display: table-header-group; }
table.data th { text-align: right; font-size: 7.2pt; font-weight: 600; color: var(--muted);
  padding: 2mm 2.5mm; border-bottom: 0.3mm solid var(--line); }
table.data td { text-align: right; padding: 1.6mm 2.5mm; border-bottom: 0.2mm solid var(--line-soft); color: var(--ink); }
table.data th:first-child, table.data td:first-child { text-align: left; padding-left: 0; }
table.data th:last-child, table.data td:last-child { padding-right: 0; }
table.data tr { break-inside: avoid; }
section.keep { break-inside: avoid; }
table.data tbody tr:nth-child(2), table.data tbody tr:nth-last-child(-n+2) { break-before: avoid; }
table.inputs td:first-child { color: var(--text); }
table.inputs tr.group th { text-align: left; padding: 3mm 0 1mm; border-bottom: 0; font-size: 7.2pt; }
table.inputs tbody.group { break-inside: avoid; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0 8mm; }
ul.notes { margin: 0; padding-left: 4.5mm; font-size: 8.6pt; color: var(--text); }
ul.notes li { margin-bottom: 1mm; }
.foot { position: fixed; left: 0; right: 0; bottom: 0; padding-top: 2.4mm; border-top: 0.3mm solid var(--line);
  font-size: 6.6pt; line-height: 1.5; color: var(--muted); background: #fff; }
@media screen { body { padding: 14mm 16mm; max-width: 210mm; margin: 0 auto; } .foot { position: static; margin-top: 8mm; } }
`;

function inputRows(
  calculator: CalculatorDefinition<CalculatorValues>,
  values: CalculatorValues,
  assumption: boolean,
): string {
  const fields = visibleFields(calculator.fields, values).filter(
    (field) => Boolean(field.assumption) === assumption,
  );
  return groupFields(fields)
    .map((run) => {
      const rows = run.fields
        .map((field) => {
          const shown = formatCalculatorInput(field, values[field.key]);
          return `<tr><td>${e(field.label)}</td><td>${e(shown)}</td></tr>`;
        })
        .join('');
      // Each run is its own row group, so a named group (a debt, a child)
      // is not split across a page break.
      return run.group
        ? `<tbody class="group"><tr class="group"><th colspan="2">${e(run.group)}</th></tr>${rows}</tbody>`
        : `<tbody>${rows}</tbody>`;
    })
    .join('');
}

/** The whole report as one HTML document. Pure, so it can be tested. */
export function buildCalculatorReportHtml(input: CalculatorReportInput): string {
  const { calculator, values, result, subjectName, preparedOn } = input;
  const name = subjectName.trim();
  const title = name ? `${calculator.title} - ${name}` : calculator.title;
  const facts = inputRows(calculator, values, false);
  const assumptions = inputRows(calculator, values, true);

  const figures = result.figures
    .map(
      (figure) =>
        `<div class="figure${figure.tone && figure.tone !== 'neutral' ? ` ${figure.tone}` : ''}"><div class="k">${e(figure.label)}</div><div class="v">${e(
          formatCalculatorNumber(figure.value, figure.format),
        )}</div>${figure.meta ? `<div class="m">${e(figure.meta)}</div>` : ''}</div>`,
    )
    .join('');

  const tables = result.tables
    .map((table) => {
      const head = table.columns.map((column) => `<th>${e(column.label)}</th>`).join('');
      const rows = table.rows
        .map(
          (row) =>
            `<tr>${row
              .map((cell, index) => {
                const format = table.columns[index]?.format;
                const text =
                  typeof cell === 'number' && format
                    ? formatCalculatorNumber(cell, format)
                    : String(cell);
                return `<td>${e(text)}</td>`;
              })
              .join('')}</tr>`,
        )
        .join('');
      const keep = table.rows.length <= KEEP_TOGETHER_ROWS ? ' class="keep"' : '';
      return `<section${keep}><h2>${e(table.title)}</h2><table class="data"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></section>`;
    })
    .join('');

  const inputsBlock = assumptions
    ? `<div class="two"><div><h2>Inputs</h2><table class="data inputs">${facts}</table></div><div><h2>Assumptions</h2><table class="data inputs">${assumptions}</table></div></div>`
    : `<h2>Inputs</h2><table class="data inputs">${facts}</table>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${e(navigateWealthPdfDocumentTitle(title))}</title>
<style>${reportCss(name ? `${calculator.title} · ${name}` : calculator.title)}</style>
</head>
<body>
<table class="sheet"><tbody><tr><td>
<div class="head">
  <img src="${e(input.logoUrl ?? reportLogoUrl())}" alt="${e(COMPANY.tradingName)}" />
  <div class="firm"><b>${e(COMPANY.legalName)}</b> t/a ${e(COMPANY.tradingName)}<br />FSP ${e(COMPANY.fspNumber)} · ${e(COMPANY.email)}</div>
</div>
<h1>${e(calculator.title)}</h1>
<p class="meta">${name ? `Prepared for <b>${e(name)}</b> · ` : ''}${e(preparedOn)}</p>
${input.notice ? `<p class="notice">${e(input.notice)}</p>\n` : ''}<div class="answer">${e(result.headline)}</div>
<div class="figures" style="grid-template-columns: repeat(${result.figures.length === 4 ? 4 : 3}, 1fr)">${figures}</div>
${inputsBlock}
${tables}
<h2>How this is worked out</h2>
<ul class="notes">${result.notes.map((note) => `<li>${e(note)}</li>`).join('')}</ul>
</td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table>
<div class="foot">${e(FOOTER_TEXT)}</div>
</body>
</html>`;
}

/** "10 Dec 2026", the date format every module uses. */
export function reportDate(date: Date): string {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${String(date.getDate()).padStart(2, '0')} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

/**
 * Opens the report in a new window and prints it ("Save as PDF" keeps real
 * text). Returns false when the browser refused the window.
 */
export function printCalculatorReport(input: CalculatorReportInput): boolean {
  const printWindow = window.open('', '_blank', 'width=1000,height=900');
  if (!printWindow) return false;
  printWindow.document.open();
  printWindow.document.write(buildCalculatorReportHtml(input));
  printWindow.document.close();

  const print = () => {
    printWindow.focus();
    printWindow.print();
  };
  // Wait for the fonts and the logo, so the first print is not in a fallback face.
  const ready = printWindow.document.fonts?.ready ?? Promise.resolve();
  void ready.then(() => window.setTimeout(print, 250));
  return true;
}
