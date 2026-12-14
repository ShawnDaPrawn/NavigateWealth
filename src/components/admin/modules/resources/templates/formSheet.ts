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
  --nwf-ink: #0d1626;
  --nwf-text: #2f3747;
  --nwf-muted: #4a5262;
  --nwf-rule: #9c9486;
  --nwf-hair: #d3ccbf;
  --nwf-label: #efebe3;
  --nwf-on-ink: #c9c2b5;
  font-family: ${SANS};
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

/* Section bar. */
${P} .nwf-bar {
  display: flex;
  align-items: center;
  gap: 2.2mm;
  min-height: 4.8mm;
  padding: 0.6mm 1.6mm;
  background: var(--nwf-ink);
  color: #ffffff;
  box-sizing: border-box;
}
${P} .nwf-bar h2 {
  margin: 0;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #ffffff;
}
${P} .nwf-bar-num {
  font-size: 9.5px;
  font-weight: 600;
  color: var(--nwf-on-ink);
  font-variant-numeric: tabular-nums;
}
${P} .nwf-bar.is-quiet {
  background: var(--nwf-label);
  border: 1px solid var(--nwf-rule);
  border-bottom: 0;
}
${P} .nwf-bar.is-quiet h2 { color: var(--nwf-ink); }
${P} .nwf-bar.is-quiet .nwf-bar-num { color: var(--nwf-muted); }

/* The grid: question in a shaded label cell, answer in a white cell. */
${P} .nwf-grid {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}
${P} .nwf-grid th,
${P} .nwf-grid td {
  border: 1px solid var(--nwf-rule);
  padding: 1mm 1.6mm;
  text-align: left;
  vertical-align: middle;
  overflow-wrap: anywhere;
}
${P} .nwf-grid th {
  width: auto;
  background: var(--nwf-label);
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--nwf-text);
}
${P} .nwf-grid td {
  height: 4.4mm;
  background: #ffffff;
  font-size: 11px;
  line-height: 1.3;
  color: var(--nwf-ink);
}
${P} .nwf-grid td.nwf-tall { height: 11mm; }
${P} .nwf-grid td.nwf-lines { height: 9mm; }
${P} .nwf-grid thead th { font-size: 9px; letter-spacing: 0.04em; }
${P} .nwf-grid .nwf-num { text-align: right; font-variant-numeric: tabular-nums; }
${P} .nwf-grid .nwf-centre { text-align: center; }
${P} .nwf-grid tfoot th { text-align: right; }

/* Tick boxes and the options beside them. */
${P} .nwf-ticks { display: flex; flex-wrap: wrap; gap: 0.6mm 4.5mm; }
${P} .nwf-tick {
  display: inline-flex;
  align-items: center;
  gap: 1.2mm;
  font-size: 10.5px;
  line-height: 1.3;
}
${P} .nwf-box {
  display: inline-block;
  flex-shrink: 0;
  width: 2.8mm;
  height: 2.8mm;
  border: 1px solid var(--nwf-ink);
  box-sizing: border-box;
  vertical-align: -0.4mm;
}
${P} .nwf-box svg { display: block; width: 100%; height: 100%; }

/* Character boxes for an ID or account number. */
${P} .nwf-comb { display: flex; flex-wrap: wrap; gap: 0.5mm; }
${P} .nwf-comb span {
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
${P} .nwf-clause { display: grid; grid-template-columns: 7mm 1fr; column-gap: 1.6mm; }
${P} .nwf-clause-num { font-size: 10.5px; font-weight: 600; text-align: right; line-height: 1.45; }
${P} .nwf-clause-title {
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  line-height: 1.45;
}

/* Running text, fine print and a note to the reader. */
${P} .nwf-text { font-size: 10.5px; line-height: 1.45; color: var(--nwf-text); }
${P} .nwf-text p { margin: 0 0 1.2mm; line-height: 1.45; }
${P} .nwf-text p:last-child { margin-bottom: 0; }
${P} .nwf-text ul,
${P} .nwf-text ol { margin: 0 0 1.2mm; padding-left: 4.5mm; }
${P} .nwf-text h3,
${P} .nwf-text h4 { margin: 1.2mm 0 0.6mm; color: var(--nwf-ink); }
${P} .nwf-text strong { color: var(--nwf-ink); }
${P} .nwf-fine { font-size: 8.5px; line-height: 1.4; color: var(--nwf-muted); column-gap: 6mm; }
${P} .nwf-fine p { margin: 0 0 1mm; }
${P} .nwf-note {
  border: 1px solid var(--nwf-hair);
  background: #fbfaf7;
  padding: 1.6mm 2.4mm;
  font-size: 10px;
  line-height: 1.4;
  color: var(--nwf-text);
}
${P} .nwf-note strong { color: var(--nwf-ink); }

/* In the builder only: where an answer will come from. */
${P} .nwf-chip {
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
