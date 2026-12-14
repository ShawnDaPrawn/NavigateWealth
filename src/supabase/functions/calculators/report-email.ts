/**
 * The emails a calculator report sends: the report to the visitor who asked
 * for it, and a short alert to the firm that a lead has arrived.
 *
 * Everything but the visitor's name comes from the calculator's definition
 * (`report.ts`), and every piece of text is escaped here. The layout, its
 * footer and the FSP line are the shared ones (GUIDELINES §25.2).
 *
 * Pure: no I/O.
 */
import { renderEmailLayout, type EmailLayoutFooter } from '../../../shared/email/emailLayout.ts';
import type { CalculatorReport, ReportLine } from './report.ts';

export const SITE = 'https://www.navigatewealth.co';

/** The line the calculator pages and Ask Vasco already publish (GUIDELINES §23). */
export const GENERAL_INFORMATION_LINE = 'General information only — not personal financial advice.';

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const CELL = 'padding:8px 0;border-bottom:1px solid #e2ddd3;vertical-align:top;';

function rowsHtml(lines: ReportLine[]): string {
  const rows = lines
    .map(
      (line) =>
        `<tr><td style="${CELL}">${escapeHtml(line.label)}${
          line.meta
            ? `<br><span style="font-size:13px;opacity:0.75;">${escapeHtml(line.meta)}</span>`
            : ''
        }</td><td style="${CELL}text-align:right;font-weight:600;white-space:nowrap;padding-left:16px;">${escapeHtml(line.value)}</td></tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 24px;">${rows}</table>`;
}

function rowsText(lines: ReportLine[]): string {
  return lines.map((line) => `${line.label}: ${line.value}`).join('\n');
}

/** "Thandi" from "Thandi Mokoena": the greeting uses the first name only. */
function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

export function calculatorPageUrl(calculatorId: string): string {
  return `${SITE}/calculators/${calculatorId}`;
}

export function visitorReportEmail(
  report: CalculatorReport,
  name: string,
  footer?: Partial<EmailLayoutFooter> | null,
): EmailContent {
  const heading = (text: string) =>
    `<h2 style="font-size:16px;margin:0 0 8px;">${escapeHtml(text)}</h2>`;
  const notes = report.notes.length
    ? `${heading('What these figures assume')}<ul style="margin:0 0 24px;padding-left:20px;">${report.notes
        .map((note) => `<li style="margin:0 0 6px;">${escapeHtml(note)}</li>`)
        .join('')}</ul>`
    : '';
  const body = [
    `<p style="font-size:17px;margin:0 0 24px;">${escapeHtml(report.headline)}</p>`,
    heading('The answer'),
    rowsHtml(report.figures),
    heading('Your figures'),
    rowsHtml(report.inputs),
    notes,
    `<p style="margin:0 0 8px;">To change a figure, open the <a href="${calculatorPageUrl(report.calculatorId)}">${escapeHtml(report.title)}</a> again: nothing you typed was kept there. An adviser can work through the answer with you, at no cost.</p>`,
  ].join('');

  const text = [
    report.title,
    '',
    report.headline,
    '',
    'The answer',
    rowsText(report.figures),
    '',
    'Your figures',
    rowsText(report.inputs),
    ...(report.notes.length ? ['', 'What these figures assume', ...report.notes] : []),
    '',
    `Open the calculator again: ${calculatorPageUrl(report.calculatorId)}`,
    `Schedule a free consultation: ${SITE}/schedule-consultation`,
    '',
    GENERAL_INFORMATION_LINE,
  ].join('\n');

  const greetingName = firstName(name);
  return {
    subject: `Your ${report.title} report — Navigate Wealth`,
    html: renderEmailLayout({
      bodyHtml: body,
      title: escapeHtml(report.title),
      subtitle: 'The report you asked for',
      greeting: greetingName ? `Hi ${escapeHtml(greetingName)},` : undefined,
      buttonUrl: `${SITE}/schedule-consultation`,
      buttonLabel: 'Schedule a Free Consultation',
      footerNote: GENERAL_INFORMATION_LINE,
      footer,
    }),
    text,
  };
}

export function firmAlertEmail(
  report: CalculatorReport,
  visitor: { name: string; email: string },
  sent: { emailed: boolean; submissionId: string },
  footer?: Partial<EmailLayoutFooter> | null,
): EmailContent {
  const who = `${visitor.name} (${visitor.email})`;
  const emailed = sent.emailed;
  const submissionUrl = `${SITE}/admin?module=submissions&type=calculator&id=${encodeURIComponent(sent.submissionId)}`;
  return {
    subject: `Calculator report: ${report.title} — ${visitor.name}`,
    html: renderEmailLayout({
      bodyHtml: `<p>${escapeHtml(who)} asked for their ${escapeHtml(report.title)} report. ${emailed ? 'It has been emailed to them.' : '<strong>The email to them did not send</strong>: the figures are in Submissions.'}</p><p style="font-size:17px;">${escapeHtml(report.headline)}</p>${rowsHtml(report.figures)}`,
      title: 'New calculator report',
      buttonUrl: submissionUrl,
      buttonLabel: 'View Submission in Admin',
      footer,
    }),
    text: `${who} asked for their ${report.title} report. ${emailed ? 'It has been emailed to them.' : 'The email to them did not send.'}\n\n${report.headline}\n\n${rowsText(report.figures)}\n\n${submissionUrl}`,
  };
}
