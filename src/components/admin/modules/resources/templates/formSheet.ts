/**
 * The look of a printed form: the Navigator document style, packed the way a
 * compliance form has to be.
 *
 * A question and its answer sit in separate cells, side by side: the question
 * in a shaded label cell, the answer in a white cell. Two or more of those
 * pairs share a row, so a page holds a full KYC form rather than a handful of
 * fields. Sections open with a navy bar; the masthead carries the full-size
 * logo, the firm's registration and a navy title band.
 *
 * Everything hangs off `.nw-form-page`, the page itself, so the preview, the
 * builder canvas, the print window and the PDF export all draw it the same
 * way, and nothing here reaches any other document. BASE_PDF_CSS is shared
 * with other documents and is not changed; these rules come after it.
 */
import interFontUrl from '../../../../../site/fonts/inter-latin-wght-normal.woff2?url';
import newsreaderFontUrl from '../../../../../site/fonts/newsreader-latin-standard-normal.woff2?url';
import { COMPANY } from '../../../../../config/companyFacts';
import { reportDate } from '../../../../../shared/calculators/report';

/** The regulatory line at the foot of every page (the calculator report carries the same). */
export const FORM_FOOTER_TEXT = `${COMPANY.legalName}, trading as ${COMPANY.tradingName}, is an Authorised Financial Services Provider – FSP ${COMPANY.fspNumber}. Registration Number: ${COMPANY.registrationNumber}. Located at ${COMPANY.addressOneLine}. For inquiries, please contact us at Tel: (012) 667 2505.`;

/** "14 Dec 2026": the date style every Navigate Wealth document uses. */
export function formIssueDate(date: Date = new Date()): string {
  return reportDate(date);
}

/**
 * Blocks drawn as a grid. Two of them in a row make one table: the second
 * moves up by the width of a rule, so the pair reads as a single grid.
 */
export const GRID_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'field_grid',
  'table',
  'checkbox_table',
  'radio_options',
  'signature',
  'compliance_question',
  'risk_profile',
  'comb_input',
  'financial_table',
  'clause_initial',
  'client_summary',
  'address_block',
  'beneficiary_table',
  'witness_signature',
  'bank_details',
  'office_use',
  'repeater',
  'non_breaking_signature',
]);

/** The class of a block's wrapper on the printed page. */
export function formBlockClass(type: string): string {
  if (type === 'section_header') return 'nw-form-block section';
  return GRID_BLOCK_TYPES.has(type) ? 'nw-form-block is-grid' : 'nw-form-block';
}

const SANS =
  "'NWF Inter', 'Inter Variable', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif";
const SERIF = "'NWF Newsreader', 'Newsreader Variable', 'Newsreader', Georgia, serif";
const P = '.nw-form-page';

/** The sheet's colours, set on whichever page draws its blocks. */
const SHEET_VARS = `  --nwf-ink: #0d1626;
  --nwf-text: #2f3747;
  --nwf-muted: #4a5262;
  --nwf-rule: #9c9486;
  --nwf-hair: #d3ccbf;
  --nwf-label: #efebe3;
  --nwf-on-ink: #c9c2b5;
`;

/**
 * How the blocks draw: bars, the grid, tick boxes, character boxes, clauses,
 * text and notes. A form page and a letter page both carry them, because a
 * letter's body is drawn by the same block renderers.
 */
const sheetBlockCss = (S: string) => `
/* Section bar. */
${S} .nwf-bar {
  display: flex;
  align-items: center;
  gap: 2.2mm;
  min-height: 4.8mm;
  padding: 0.6mm 1.6mm;
  background: var(--nwf-ink);
  color: #ffffff;
  box-sizing: border-box;
}
${S} .nwf-bar h2 {
  margin: 0;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #ffffff;
}
${S} .nwf-bar-num {
  font-size: 9.5px;
  font-weight: 600;
  color: var(--nwf-on-ink);
  font-variant-numeric: tabular-nums;
}
${S} .nwf-bar.is-quiet {
  background: var(--nwf-label);
  border: 1px solid var(--nwf-rule);
  border-bottom: 0;
}
${S} .nwf-bar.is-quiet h2 { color: var(--nwf-ink); }
${S} .nwf-bar.is-quiet .nwf-bar-num { color: var(--nwf-muted); }

/* The grid: question in a shaded label cell, answer in a white cell. */
${S} .nwf-grid {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}
${S} .nwf-grid th,
${S} .nwf-grid td {
  border: 1px solid var(--nwf-rule);
  padding: 1mm 1.6mm;
  text-align: left;
  vertical-align: middle;
  overflow-wrap: anywhere;
}
${S} .nwf-grid th {
  width: auto;
  background: var(--nwf-label);
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--nwf-text);
}
${S} .nwf-grid td {
  height: 4.4mm;
  background: #ffffff;
  font-size: 11px;
  line-height: 1.3;
  color: var(--nwf-ink);
}
${S} .nwf-grid td.nwf-tall { height: 11mm; }
${S} .nwf-grid td.nwf-signed {
  font-family: ${SERIF};
  font-size: 13px;
  font-style: italic;
  vertical-align: bottom;
}
${S} .nwf-grid td.nwf-lines { height: 9mm; }
${S} .nwf-grid thead th { font-size: 9px; letter-spacing: 0.04em; }
${S} .nwf-grid .nwf-num { text-align: right; font-variant-numeric: tabular-nums; }
${S} .nwf-grid .nwf-centre { text-align: center; }
${S} .nwf-grid tfoot th { text-align: right; }

/* Tick boxes and the options beside them. */
${S} .nwf-ticks { display: flex; flex-wrap: wrap; gap: 0.6mm 4.5mm; }
${S} .nwf-tick {
  display: inline-flex;
  align-items: center;
  gap: 1.2mm;
  font-size: 10.5px;
  line-height: 1.3;
}
${S} .nwf-box {
  display: inline-block;
  flex-shrink: 0;
  width: 2.8mm;
  height: 2.8mm;
  border: 1px solid var(--nwf-ink);
  box-sizing: border-box;
  vertical-align: -0.4mm;
}
${S} .nwf-box svg { display: block; width: 100%; height: 100%; }

/* Character boxes for an ID or account number. */
${S} .nwf-comb { display: flex; flex-wrap: wrap; gap: 0.5mm; }
${S} .nwf-comb span {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 4.4mm;
  height: 4.6mm;
  border: 1px solid var(--nwf-rule);
  box-sizing: border-box;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/* A numbered clause: the number in its own column, the title, the text. */
${S} .nwf-clause { display: grid; grid-template-columns: 7mm 1fr; column-gap: 1.6mm; }
${S} .nwf-clause-num { font-size: 10.5px; font-weight: 600; text-align: right; line-height: 1.45; }
${S} .nwf-clause-title {
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  line-height: 1.45;
}

/* Running text, fine print and a note to the reader. */
${S} .nwf-text { font-size: 10.5px; line-height: 1.45; color: var(--nwf-text); }
${S} .nwf-text p { margin: 0 0 1.2mm; line-height: 1.45; }
${S} .nwf-text p:last-child { margin-bottom: 0; }
${S} .nwf-text ul,
${S} .nwf-text ol { margin: 0 0 1.2mm; padding-left: 4.5mm; }
${S} .nwf-text ul { list-style: disc; }
${S} .nwf-text ol { list-style: decimal; }
${S} .nwf-text h3,
${S} .nwf-text h4 { margin: 1.2mm 0 0.6mm; color: var(--nwf-ink); }
${S} .nwf-text strong { color: var(--nwf-ink); }
${S} .nwf-fine { font-size: 8.5px; line-height: 1.4; color: var(--nwf-muted); column-gap: 6mm; }
${S} .nwf-fine p { margin: 0 0 1mm; }
${S} .nwf-note {
  border: 1px solid var(--nwf-hair);
  background: #fbfaf7;
  padding: 1.6mm 2.4mm;
  font-size: 10px;
  line-height: 1.4;
  color: var(--nwf-text);
}
${S} .nwf-note strong { color: var(--nwf-ink); }

/* In the builder only: when a conditional section is shown, and its extent. */
${S} .nwf-conditional { border-left: 2px dashed #c4b5fd; padding-left: 1.6mm; }
${S} .nwf-condition { margin-bottom: 1mm; font-size: 9px; line-height: 1.4; color: #5b21b6; }

/* In the builder only: where an answer will come from. */
${S} .nwf-chip {
  display: inline-block;
  max-width: 100%;
  padding: 0 1mm;
  border-radius: 2px;
  background: #f4f1fb;
  color: #5b21b6;
  font-size: 9px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
`;

export const FORM_SHEET_CSS = `
@font-face {
  font-family: 'NWF Inter';
  font-style: normal;
  font-display: block;
  font-weight: 100 900;
  src: url('${interFontUrl}') format('woff2-variations'), url('${interFontUrl}') format('woff2');
}
@font-face {
  font-family: 'NWF Newsreader';
  font-style: normal;
  font-display: block;
  font-weight: 200 800;
  src: url('${newsreaderFontUrl}') format('woff2-variations'), url('${newsreaderFontUrl}') format('woff2');
}

${P} {
${SHEET_VARS}  font-family: ${SANS};
  font-size: 10.5px;
  line-height: 1.4;
  color: var(--nwf-ink);
}

/* Masthead: the logo at full size, the firm's registration, a navy title band. */
${P} .nwf-masthead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6mm;
  padding-bottom: 2.6mm;
}
${P} .nwf-firm {
  text-align: right;
  font-size: 9.5px;
  line-height: 1.42;
  color: var(--nwf-text);
}
${P} .nwf-firm strong { color: var(--nwf-ink); font-weight: 600; }
${P} .nwf-titleband {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4mm;
  padding: 2mm 3.2mm;
  background: var(--nwf-ink);
  color: #ffffff;
}
${P} .nwf-titleband h1 {
  margin: 0;
  font-family: ${SERIF};
  font-size: 22px;
  font-weight: 500;
  line-height: 1.18;
  letter-spacing: -0.005em;
  color: #ffffff;
}
${P} .nwf-meta {
  font-size: 9.5px;
  white-space: nowrap;
  color: var(--nwf-on-ink);
}
${P} .nwf-meta strong { color: #ffffff; font-weight: 600; }
${P} .nwf-letterhead { margin-bottom: 3.2mm; }

/* Later pages: the logo, small, and the form's name. */
${P} .nw-running-head {
  border-bottom: 1px solid var(--nwf-ink);
  margin-bottom: 3.2mm;
  padding-bottom: 1.6mm;
}
${P} .nw-running-title {
  font-family: ${SERIF};
  font-size: 12px;
  font-weight: 500;
  color: var(--nwf-ink);
}

/* Blocks sit close; a section opens with a little more air above its bar. */
${P} .nw-form-block { margin-top: 1.6mm; }
${P} .nw-form-block.section { margin-top: 3.2mm; }
${P} .nw-form-block:first-child,
${P} .nw-form-block.section + .nw-form-block { margin-top: 0; }
${P} .nw-form-block.is-grid + .nw-form-block.is-grid { margin-top: -1px; }

${sheetBlockCss(P)}
/* Footer: the regulatory line and the page number. */
${P} .pdf-footer {
  border-top: 1px solid var(--nwf-rule);
  padding-top: 1.6mm;
  font-size: 8.5px;
  line-height: 1.4;
  color: var(--nwf-muted);
}
${P} .footer-row { gap: 6mm; }
${P} .footer-text { order: 0; }
${P} .footer-page {
  order: 1;
  width: auto;
  font-weight: 600;
  color: var(--nwf-ink);
}
`;

/**
 * The blocks on a letter page. The grid, ticks and boxes draw as on a form;
 * text and headings keep the letter's own typography rather than the form's
 * navy bars, until letters have their own redesign.
 */
const L = '.letter-page';
export const LETTER_SHEET_CSS = `
${L} {
${SHEET_VARS}}
${sheetBlockCss(L)}
${L} .nwf-bar {
  align-items: baseline;
  min-height: 0;
  padding: 0;
  margin-bottom: 1mm;
  background: none;
  color: var(--nwf-ink);
}
${L} .nwf-bar h2 { font-size: 10.5px; letter-spacing: 0.06em; color: var(--nwf-ink); }
${L} .nwf-bar-num { font-size: 10.5px; color: #6d28d9; }
${L} .nwf-text { font-size: 9.5px; line-height: 1.5; text-align: justify; color: inherit; }
${L} .nwf-text p { margin: 0.5mm 0; line-height: 1.5; }
${L} .nwf-text ul,
${L} .nwf-text ol { margin: 0.5mm 0; padding-left: 4mm; }
${L} .nwf-text h3 { font-size: 10.5px; margin: 1mm 0; }
${L} .nwf-text h4 { font-size: 10px; margin: 0.5mm 0; }
`;
