/**
 * The RMCP as a PDF: the document FICA section 42 expects to be available to
 * staff and to the regulator on request.
 *
 * It is written entirely from an `RmcpConfig`, in the order of the on-screen
 * programme document, so it says what that version of the configuration says
 * and nothing else. A version that is not approved carries "DRAFT, NOT
 * APPROVED" on every page.
 *
 * Wording rule: nothing here may claim the system does something by itself
 * unless it does. Starting due reviews and screening again after a list change
 * are worded neutrally; every other duty names the person who carries it.
 *
 * jsPDF and its table plugin are loaded only when someone downloads the
 * document, so they stay out of the main bundle.
 */
import type { jsPDF } from 'jspdf';
import type { UserOptions } from 'jspdf-autotable';
import {
  NEED_LABELS,
  RISK_BANDS,
  RISK_BAND_LABELS,
  SUBJECT_KINDS,
  SUBJECT_KIND_LABELS,
  addMonths,
  saDate,
  type RmcpConfig,
  type RmcpFramework,
  type RmcpVersionSummary,
} from '../../../../../../shared/compliance';
import { formatDate, today } from '../../format';
import {
  BOTTOM,
  INK,
  LEFT,
  LINE,
  LOGO_ASPECT,
  MUTED,
  PAGE_W,
  PAPER,
  RIGHT,
  TEXT,
  TOP,
  VIOLET,
  WIDTH,
  Writer,
  type AutoTable,
  type Doc,
} from '../report/reportPdf';
import { drawsAnyText, pdfLetters } from '@/shared/formatting/pdfLetters';
import { bandRange } from './configHelpers';

export interface ProgrammePdfOptions {
  /** The logo as a PNG data URL. Without it the pages carry the name in type. */
  logo?: string;
  /** Every version that was approved, newest first, for the version history. */
  versions?: RmcpVersionSummary[];
  /** The day the file was made (YYYY-MM-DD). Today when left out. */
  generatedOn?: string;
}

type GStateConstructor = new (parameters: { opacity?: number }) => unknown;

export type ProgrammeStatus = 'live' | 'draft' | 'replaced';

export const DRAFT_MARK = 'DRAFT, NOT APPROVED';
export const PROGRAMME_TITLE = 'Risk Management and Compliance Programme';

const STATUS_LABEL: Record<ProgrammeStatus, string> = {
  live: 'Live',
  draft: 'Draft, not approved',
  replaced: 'Replaced',
};
const RED = '#B42318';

/** Only an approved version that is still in force counts as live. */
export function programmeStatus(config: RmcpConfig): ProgrammeStatus {
  if (!config.approvedAt || config.status === 'draft') return 'draft';
  return config.status === 'replaced' ? 'replaced' : 'live';
}

/** "Navigate-Wealth-RMCP-v3.2.pdf", or "...-v3.3-draft.pdf" for a version that is not approved. */
export function programmeFileName(config: RmcpConfig): string {
  const version = (config.version || '0').replace(/[^0-9A-Za-z.]+/g, '-').replace(/^-+|-+$/g, '');
  const draft = programmeStatus(config) === 'draft' ? '-draft' : '';
  return `Navigate-Wealth-RMCP-v${version || '0'}${draft}.pdf`;
}

const named = (value: string, fallback = 'Not set') => value.trim() || fallback;
const onOff = (value: boolean) => (value ? 'On' : 'Off');
const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`;
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** Build the PDF. Call `.save(programmeFileName(config))` or `.output(...)` on the result. */
export async function buildProgrammePdf(
  config: RmcpConfig,
  opts: ProgrammePdfOptions = {},
): Promise<jsPDF> {
  const [{ jsPDF: JsPdf, GState }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const status = programmeStatus(config);
  const doc: Doc = drawsAnyText(new JsPdf({ unit: 'mm', format: 'a4', orientation: 'portrait' }));
  doc.setProperties({
    title: `${PROGRAMME_TITLE}, version ${config.version}${status === 'draft' ? ' (draft)' : ''}`,
    subject: 'Financial Intelligence Centre Act 38 of 2001, section 42',
    author: 'Navigate Wealth',
  });
  const w = new Writer(doc, autoTable as AutoTable);
  const live = SUBJECT_KINDS.map((kind) => config.frameworks[kind]).filter(
    (framework): framework is RmcpFramework => framework?.status === 'live',
  );

  titlePage(w, config, status, live, opts);
  w.newPage();
  purposeAndPeople(w, config);
  businessRisk(w, config);
  for (const framework of live) frameworkPart(w, framework);
  changingARating(w, config);
  identity(w);
  screening(w, config);
  reporting(w, config);
  records(w, config);
  staff(w, config);
  automation(w, config);
  versionHistory(w, config, status, opts.versions ?? []);
  approval(w, config, status);

  runningHeadAndFoot(doc, config, status, opts.logo, GState);
  return doc;
}

// ── Pieces ──────────────────────────────────────────────────────────────────

/** A heading inside a section. Only starts where `following` millimetres fit under it. */
function sub(w: Writer, text: string, following = 20) {
  w.ensure(6 + following);
  w.font(9.5, 'bold', INK);
  w.doc.text(pdfLetters(text), LEFT, w.y + 3.5);
  w.y += 6.5;
}

/** The first heading of an account type's part: larger, with a rule above. */
function part(w: Writer, eyebrow: string, title: string) {
  w.ensure(60);
  w.y += 2;
  w.doc.setDrawColor(INK);
  w.doc.setLineWidth(0.3);
  w.doc.line(LEFT, w.y, LEFT + WIDTH, w.y);
  w.y += 6;
  w.font(7.5, 'bold', VIOLET);
  w.doc.text(pdfLetters(eyebrow.toUpperCase()), LEFT, w.y, { charSpace: 0.4 });
  w.y += 6.5;
  w.font(16, 'normal', INK, 'times');
  w.doc.text(pdfLetters(title), LEFT, w.y);
  w.y += 6;
}

/** A table that stays on one page whenever it fits on one. */
const TOGETHER: Partial<UserOptions> = { pageBreak: 'avoid' };

function titlePage(
  w: Writer,
  config: RmcpConfig,
  status: ProgrammeStatus,
  live: RmcpFramework[],
  opts: ProgrammePdfOptions,
) {
  const { doc } = w;
  const s = config.settings;
  // The logo, large. The running header leaves it off this page.
  let drewLogo = false;
  if (opts.logo) {
    try {
      doc.addImage(opts.logo, 'PNG', LEFT, 41, 9 * LOGO_ASPECT, 9, 'nw-logo', 'FAST');
      drewLogo = true;
    } catch {
      // An unreadable image falls back to the name in type.
    }
  }
  if (!drewLogo) {
    w.font(24, 'normal', INK, 'times');
    doc.text('Navigate Wealth', LEFT, 50);
  }
  w.y = 78;
  w.font(8, 'bold', VIOLET);
  doc.text('FINANCIAL INTELLIGENCE CENTRE ACT 38 OF 2001, SECTION 42', LEFT, w.y, {
    charSpace: 0.4,
  });
  w.y += 14;
  w.font(30, 'normal', INK, 'times');
  for (const line of ['Risk Management and', 'Compliance Programme']) {
    doc.text(line, LEFT, w.y);
    w.y += 12.5;
  }
  w.y += 6;

  if (status === 'draft') {
    doc.setDrawColor(RED);
    doc.setLineWidth(0.6);
    doc.roundedRect(LEFT, w.y, WIDTH, 22, 1, 1, 'S');
    w.font(14, 'bold', RED);
    doc.text(DRAFT_MARK, LEFT + 6, w.y + 9);
    w.font(9, 'normal', TEXT);
    doc.text(
      w.lines(
        'This version has not been approved under section 42(2B) of the Act and is not in force. Do not rely on it.',
        WIDTH - 12,
      ),
      LEFT + 6,
      w.y + 15,
    );
    w.y += 29;
  } else if (status === 'replaced') {
    w.note(
      'This version has been replaced by a later one and is no longer in force. It is kept as a record of what applied while it was live.',
    );
  }

  w.pairs([
    { label: 'Version', value: config.version },
    { label: 'Status', value: STATUS_LABEL[status] },
    {
      label: 'Approved by',
      value: status === 'draft' ? 'Not approved' : named(config.approvedBy, 'Not recorded'),
    },
    {
      label: 'Approved on',
      value: status === 'draft' ? 'Not approved' : formatDate(config.approvedAt),
    },
    { label: 'Compliance officer', value: named(s.complianceOfficer) },
    {
      label: 'Next review due',
      value:
        status === 'live' && config.approvedAt
          ? formatDate(addMonths(saDate(config.approvedAt), 12))
          : status === 'draft'
            ? '12 months after approval'
            : 'Not applicable',
    },
    { label: 'Applies to', value: live.map((f) => SUBJECT_KIND_LABELS[f.kind]).join(', ') || '-' },
    { label: 'Document made on', value: formatDate(opts.generatedOn ?? today()) },
  ]);

  w.y += 2;
  sub(w, 'What this document covers');
  w.paragraph(
    [
      'Purpose and scope',
      'Who is responsible',
      'Our business risk assessment',
      ...live.map((f) => `How we rate ${SUBJECT_KIND_LABELS[f.kind].toLowerCase()}`),
      'Changing a rating by hand',
      'Identity',
      'Sanctions and politically exposed persons',
      'Reporting',
      'Records',
      'Staff screening and training',
      'Ongoing monitoring',
      'Version history',
      'Approval and review',
    ].join('  |  '),
    { size: 9, colour: MUTED },
  );
  w.paragraph(
    'This document is written out from the configuration approved in the Navigate Wealth compliance system, so it matches the questions, points and rules that risk reports are scored with under this version.',
    { size: 9, colour: MUTED },
  );
}

function purposeAndPeople(w: Writer, config: RmcpConfig) {
  const s = config.settings;
  w.heading('Purpose and scope');
  w.paragraph(
    'Navigate Wealth is an accountable institution under Schedule 1 of the Act. This programme sets out how we identify, assess, monitor, mitigate and manage the risk that our services are used for money laundering, terrorist financing or proliferation financing. It applies to everyone who works for Navigate Wealth.',
  );
  w.paragraph(
    'The programme is available to every member of staff, and to the Financial Intelligence Centre or a supervisory body on request.',
  );

  w.heading('Who is responsible', 30);
  w.table(
    ['Role', 'Person'],
    [
      ['Approves the programme and high-risk relationships', named(s.approver)],
      ['Compliance officer', named(s.complianceOfficer)],
      ['Stands in for the compliance officer', named(s.deputy)],
    ],
    { 0: { cellWidth: 110 }, 1: { textColor: INK, fontStyle: 'bold' } },
    TOGETHER,
  );
}

function businessRisk(w: Writer, config: RmcpConfig) {
  w.heading('Our business risk assessment', 34);
  if (config.businessRisk.length === 0) {
    w.paragraph('No business risk areas are recorded in this version.');
    return;
  }
  w.table(
    ['Area', 'What we see', 'Before controls', 'Controls', 'After controls'],
    config.businessRisk.map((b) => [
      b.area,
      b.observation,
      RISK_BAND_LABELS[b.inherent],
      b.controls,
      RISK_BAND_LABELS[b.residual],
    ]),
    {
      0: { cellWidth: 30, textColor: INK, fontStyle: 'bold' },
      1: { cellWidth: 48 },
      2: { cellWidth: 20 },
      4: { cellWidth: 20 },
    },
  );
}

function answerFlag(answer: { alwaysHigh?: boolean; atLeastMedium?: boolean }): string {
  if (answer.alwaysHigh) return 'Always High';
  if (answer.atLeastMedium) return 'At least Medium';
  return '';
}

function frameworkPart(w: Writer, framework: RmcpFramework) {
  const name = SUBJECT_KIND_LABELS[framework.kind];
  part(w, 'Account type', `How we rate ${name.toLowerCase()}`);
  w.paragraph(
    'Before a relationship starts, and at each review, we complete a risk report. Each answer carries points. Points are scaled by the weight of the risk factor to give a score out of 100.',
  );

  sub(w, 'Risk factors and weights', 26);
  w.table(
    ['Risk factor', 'What it looks at', 'Weight', 'Questions'],
    framework.factors.map((f) => [
      f.name,
      f.description,
      `${f.weight}%`,
      String(f.questions.length),
    ]),
    {
      0: { cellWidth: 46, textColor: INK, fontStyle: 'bold' },
      2: { cellWidth: 18, halign: 'right' },
      3: { cellWidth: 20, halign: 'right' },
    },
  );

  sub(w, 'Questions, answers and points', 40);
  w.paragraph(
    'An answer marked "Always High" rates the person High whatever the score. An answer marked "At least Medium" rules out a Low rating.',
    { size: 8.5, colour: MUTED, gap: 3 },
  );
  let number = 0;
  for (const factor of framework.factors) {
    if (factor.questions.length === 0) continue;
    sub(w, `${factor.name} (${factor.weight}% of the score)`, 30);
    for (const question of factor.questions) {
      number += 1;
      w.table(
        [`${number}. ${question.text}`, 'Points', 'Effect on the rating'],
        question.answers.map((a) => [a.label, String(a.points), answerFlag(a)]),
        {
          1: { cellWidth: 16, halign: 'right' },
          2: { cellWidth: 36, textColor: RED, fontStyle: 'bold' },
        },
        { ...TOGETHER, headStyles: { fillColor: PAPER, textColor: INK, fontStyle: 'bold' } },
      );
      w.y -= 1.5;
    }
    w.y += 2;
  }

  sub(w, 'Ratings and what each one means', 34);
  w.table(
    ['Rating', 'Score', 'Due diligence', 'Review every', 'Signed off by'],
    RISK_BANDS.map((band) => [
      RISK_BAND_LABELS[band],
      bandRange(framework, band),
      framework.bandRules[band].dueDiligence,
      months(framework.bandRules[band].reviewMonths),
      framework.bandRules[band].approver,
    ]),
    {
      0: { cellWidth: 22, textColor: INK, fontStyle: 'bold' },
      1: { cellWidth: 20 },
      3: { cellWidth: 26 },
    },
    TOGETHER,
  );
  const notes = RISK_BANDS.filter((band) => framework.bandRules[band].note.trim());
  if (notes.length) {
    w.table(
      ['Rating', 'What the report says about it'],
      notes.map((band) => [RISK_BAND_LABELS[band], framework.bandRules[band].note]),
      { 0: { cellWidth: 22, textColor: INK, fontStyle: 'bold' } },
      TOGETHER,
    );
  }

  sub(w, 'Due diligence requirements', 30);
  if (framework.requirements.length === 0) {
    w.paragraph('No requirements are set for this account type.');
  } else {
    w.table(
      ['Requirement', 'Legal basis', 'Low', 'Medium', 'High'],
      framework.requirements.map((r) => [
        r.name + (r.statutory ? ' (required for every rating: it cannot be lowered)' : ''),
        r.basis,
        NEED_LABELS[r.low],
        NEED_LABELS[r.medium],
        NEED_LABELS[r.high],
      ]),
      {
        0: { textColor: INK },
        1: { cellWidth: 30 },
        2: { cellWidth: 22 },
        3: { cellWidth: 22 },
        4: { cellWidth: 22 },
      },
    );
  }

  sub(w, 'Rules that override the score', 26);
  if (framework.overrides.length === 0) {
    w.paragraph('There are no override rules for this account type.');
  } else {
    w.table(
      ['When', 'What happens', 'Basis'],
      framework.overrides.map((o) => [o.when, o.outcome, o.basis]),
      { 0: { cellWidth: 62, textColor: INK }, 2: { cellWidth: 30 } },
    );
  }
}

function identity(w: Writer) {
  w.heading('Identity');
  w.paragraph(
    "A member of staff looks at each person's identity document and compares the photograph and the names before the relationship starts. The system checks only that a South African ID number is well formed; it is not connected to Home Affairs. If we cannot complete due diligence we do not start, or we end, the relationship and the compliance officer considers a report to the Centre (section 21E).",
  );
}

function changingARating(w: Writer, config: RmcpConfig) {
  w.heading('Changing a rating by hand');
  w.paragraph(
    config.settings.advisersMayRaise
      ? 'An adviser may raise a rating above the score, with a written reason. Only the person who approves high-risk relationships may lower one, and never below a rating that a rule in this programme fixes.'
      : 'Only the person who approves high-risk relationships may change a rating by hand, with a written reason, and never below a rating that a rule in this programme fixes.',
  );
}

function screening(w: Writer, config: RmcpConfig) {
  const s = config.settings;
  w.heading('Sanctions and politically exposed persons', 40);
  w.paragraph(
    'Every client and staff member is screened before the relationship starts. ' +
      (config.automation.rescreenOnListChange
        ? 'Everyone is screened again when a list changes. '
        : 'The compliance officer decides when everyone is screened again after a list changes. ') +
      'A person decides every possible match: the system only finds names that are alike.',
  );
  w.table(
    ['Setting', 'This version'],
    [
      [
        'Lists used',
        'Sanctions lists, politically exposed person lists and our internal list, as loaded under Screening lists in the compliance system. The compliance officer keeps them current: each list is uploaded by a person and is not fetched from its publisher.',
      ],
      ['A name is a possible match from', `${s.matchThreshold}% similarity`],
      [
        'Date of birth',
        s.useDateOfBirth
          ? 'Used to rank namesakes. A different year of birth lowers the match without hiding it.'
          : 'Not used to rank namesakes.',
      ],
      [
        'A list is out of date after',
        `${days(s.listStaleDays)} without being replaced. It is then marked out of date for the compliance officer to replace.`,
      ],
    ],
    { 0: { cellWidth: 56, textColor: INK, fontStyle: 'bold' } },
    TOGETHER,
  );
  w.paragraph(
    'On a confirmed sanctions match the report for that person is stopped (section 26B). We do not transact, we freeze any property we hold, and the compliance officer files a terrorist property report within 5 business days. A confirmed politically exposed person is rated and approved as this programme requires.',
  );
}

function reporting(w: Writer, config: RmcpConfig) {
  const officer = config.settings.complianceOfficer.trim();
  w.heading('Reporting', 40);
  w.table(
    ['Report', 'Deadline', 'Basis', 'Filed by'],
    [
      ['Suspicious or unusual transaction', '15 business days', 's29', 'Compliance officer'],
      ['Cash over R49 999.99', '3 business days', 's28', 'Compliance officer'],
      ['Terrorist property', '5 business days', 's28A', 'Compliance officer'],
    ],
    { 0: { textColor: INK }, 1: { cellWidth: 34 }, 2: { cellWidth: 20 }, 3: { cellWidth: 40 } },
    TOGETHER,
  );
  w.paragraph(
    `Anyone who works for Navigate Wealth raises a concern with the compliance officer${officer ? ` (${officer})` : ''}, or with ${named(config.settings.deputy, 'the person who stands in for them')} when they are away. The compliance officer decides whether to report and files the report with the Centre. Nobody may tell a client, or anyone else, that a report has been or may be made.`,
  );
}

function records(w: Writer, config: RmcpConfig) {
  w.heading('Records');
  w.paragraph(
    `We keep due diligence records for ${config.settings.retentionYears} years after the relationship ends, and records of reports for 5 years after they are filed. The compliance officer is responsible for making sure they can be produced when the Centre or a supervisory body asks.`,
  );
}

function staff(w: Writer, config: RmcpConfig) {
  const s = config.settings;
  w.heading('Staff screening and training');
  w.paragraph(
    `The compliance officer screens every staff member before appointment and every ${months(s.staffScreeningMonths)} after that (Directive 8), and makes sure everyone receives FICA training every ${months(s.trainingMonths)}. Each screening is kept as a staff screening report, and training is recorded in the compliance registers.`,
  );
}

function automation(w: Writer, config: RmcpConfig) {
  const a = config.automation;
  w.heading('Ongoing monitoring', 40);
  w.paragraph(
    'These are the monitoring settings recorded in this version. Where a row names a person, the task is that person’s duty: the system records the setting and does not carry the task out for them.',
  );
  const triggers: Array<[string, boolean]> = [
    ['Name, ID number or nationality changes', a.triggers.identity],
    ['Home address or country of tax residence changes', a.triggers.address],
    [
      'The client declares they are politically exposed, or changes their source of funds',
      a.triggers.declarations,
    ],
    ['An adviser flags unusual behaviour', a.triggers.adviserFlag],
  ];
  w.table(
    ['Setting', 'This version', 'What it means'],
    [
      [
        'Start a review before a rating expires',
        `${days(a.draftLeadDays)} before`,
        'Reviews are started ahead of the due date. The adviser completes each one and the rating is signed off as set out above.',
      ],
      [
        'Screen everyone again when a list changes',
        onOff(a.rescreenOnListChange),
        a.rescreenOnListChange
          ? 'Everyone is screened again when a list changes. The compliance officer decides every possible match.'
          : 'The compliance officer decides when everyone is screened again after a list changes.',
      ],
      [
        "Start a review with the last report's answers",
        onOff(a.copyLastAnswers),
        a.copyLastAnswers
          ? 'The adviser confirms or changes every answer before the review is finalised.'
          : 'The adviser answers every question afresh at each review.',
      ],
      [
        'Tell the adviser when a review is due',
        onOff(a.createAdviserTask),
        'The compliance officer makes sure the adviser knows that a review is due.',
      ],
      [
        'Follow up an overdue review',
        `After ${days(a.escalateOverdueDays)}`,
        'The compliance officer follows up a review that is overdue by this long. Overdue reviews are listed on the compliance overview.',
      ],
      ...triggers.map(([label, on]): string[] => [
        `New report when: ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
        onOff(on),
        on
          ? 'The adviser starts a new report when this changes. Where there is reason to doubt what a client told us before, identity and due diligence are done again (section 21D).'
          : 'Not required by this version. Section 21D still applies where there is reason to doubt what a client told us before.',
      ]),
      [
        'No new client without a finalised risk report',
        onOff(a.blockApprovalWithoutReport),
        a.blockApprovalWithoutReport
          ? 'The person who approves an application checks that a risk report has been finalised first.'
          : 'Not required by this version.',
      ],
    ],
    { 0: { cellWidth: 56, textColor: INK }, 1: { cellWidth: 26, fontStyle: 'bold' } },
  );
}

function versionHistory(
  w: Writer,
  config: RmcpConfig,
  status: ProgrammeStatus,
  versions: RmcpVersionSummary[],
) {
  w.heading('Version history', 30);
  const rows = versions.map((v) => [
    v.version,
    v.status === 'draft' ? 'Draft' : v.status === 'live' ? 'Live' : 'Replaced',
    formatDate(v.approvedAt),
    v.approvedBy || '-',
    v.changeSummary || '-',
  ]);
  if (!versions.some((v) => v.version === config.version)) {
    rows.unshift([
      config.version,
      status === 'draft' ? 'Draft' : STATUS_LABEL[status],
      status === 'draft' ? 'Not approved' : formatDate(config.approvedAt),
      status === 'draft' ? '-' : config.approvedBy || '-',
      config.changeSummary || (status === 'draft' ? 'This document.' : '-'),
    ]);
  }
  w.table(['Version', 'Status', 'Approved', 'Approved by', 'What changed'], rows, {
    0: { cellWidth: 18, textColor: INK, fontStyle: 'bold' },
    1: { cellWidth: 22 },
    2: { cellWidth: 26 },
    3: { cellWidth: 36 },
  });
  w.paragraph(
    'Earlier versions are kept, and every finalised risk report keeps the version it was scored under.',
    { size: 8.5, colour: MUTED },
  );
}

function approval(w: Writer, config: RmcpConfig, status: ProgrammeStatus) {
  const { doc } = w;
  const s = config.settings;
  w.heading('Approval and review', 78);
  w.paragraph(
    `This programme is reviewed at least every 12 months and whenever our business risk assessment changes. ${named(s.approver, 'The person who approves the programme')} approves each version before it takes effect (section 42(2B)), and earlier versions are kept.`,
  );
  w.paragraph(
    status === 'draft'
      ? 'This version has not been approved. The signature lines below are for the record once it is.'
      : `Version ${config.version} was approved in the compliance system by ${named(config.approvedBy, 'a person whose name was not recorded')} on ${formatDate(config.approvedAt)}. The signature lines below are for a signed paper copy.`,
  );

  // Signature block, kept in one piece.
  w.ensure(46);
  const colW = (WIDTH - 10) / 2;
  const signers = [
    { role: 'Approved by', name: named(s.approver, '') },
    { role: 'Compliance officer', name: named(s.complianceOfficer, '') },
  ];
  const top = w.y + 16;
  signers.forEach((signer, i) => {
    const x = LEFT + i * (colW + 10);
    doc.setDrawColor(INK);
    doc.setLineWidth(0.3);
    doc.line(x, top, x + colW, top);
    w.font(7.5, 'normal', MUTED);
    doc.text('Signature', x, top + 4);
    w.font(9.5, 'bold', INK);
    doc.text(pdfLetters(signer.name || 'Name:'), x, top + 11);
    w.font(8.5, 'normal', MUTED);
    doc.text(signer.role, x, top + 15.5);
    doc.line(x, top + 26, x + colW * 0.55, top + 26);
    w.font(7.5, 'normal', MUTED);
    doc.text('Date', x, top + 30);
  });
  w.y = top + 34;
}

// ── Running header and footer ───────────────────────────────────────────────

function runningHeadAndFoot(
  doc: Doc,
  config: RmcpConfig,
  status: ProgrammeStatus,
  logo: string | undefined,
  GStateClass: GStateConstructor,
) {
  const pages = doc.getNumberOfPages();
  const version = pdfLetters(config.version);
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);

    if (status === 'draft') watermark(doc, GStateClass);

    // Page 1 is the title page, which carries the logo large.
    let drewLogo = page === 1;
    if (logo && !drewLogo) {
      try {
        doc.addImage(logo, 'PNG', LEFT, 11, 5 * LOGO_ASPECT, 5, 'nw-logo', 'FAST');
        drewLogo = true;
      } catch {
        // An unreadable image falls back to the name in type.
      }
    }
    if (!drewLogo) {
      doc.setFont('times', 'normal');
      doc.setFontSize(15);
      doc.setTextColor(INK);
      doc.text('Navigate Wealth', LEFT, 18);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(INK);
    doc.text(`RMCP version ${version}`, PAGE_W - RIGHT, 13, { align: 'right' });
    doc.setFont('helvetica', status === 'draft' ? 'bold' : 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(status === 'draft' ? RED : MUTED);
    doc.text(status === 'draft' ? DRAFT_MARK : STATUS_LABEL[status], PAGE_W - RIGHT, 17, {
      align: 'right',
    });
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(MUTED);
    doc.text(PROGRAMME_TITLE, PAGE_W - RIGHT, 21, { align: 'right' });
    doc.setDrawColor(LINE);
    doc.setLineWidth(0.2);
    doc.line(LEFT, 26, PAGE_W - RIGHT, 26);

    doc.line(LEFT, 277, PAGE_W - RIGHT, 277);
    doc.setFontSize(6.8);
    doc.setTextColor(MUTED);
    doc.text(
      'Navigate Wealth. Financial Intelligence Centre Act 38 of 2001, section 42.',
      LEFT,
      281,
    );
    if (status === 'draft') {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(RED);
      doc.text(`${DRAFT_MARK}. Not in force.`, LEFT, 284.2);
      doc.setTextColor(MUTED);
    }
    doc.setFont('helvetica', 'bold');
    doc.text('Confidential', PAGE_W - RIGHT, 281, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(`RMCP version ${version}`, PAGE_W - RIGHT, 284.2, { align: 'right' });
    doc.text(`Page ${page} of ${pages}`, PAGE_W - RIGHT, 287.4, { align: 'right' });
  }
}

/** A pale diagonal mark across the page, drawn so the text under it stays readable. */
function watermark(doc: Doc, GStateClass: GStateConstructor) {
  doc.saveGraphicsState();
  try {
    doc.setGState(new GStateClass({ opacity: 0.1 }));
  } catch {
    // Without transparency the header and footer still carry the mark.
    doc.restoreGraphicsState();
    return;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(54);
  doc.setTextColor(RED);
  // Centred by hand: jsPDF aligns before it rotates.
  const half = doc.getTextWidth(DRAFT_MARK) / 2 / Math.SQRT2;
  doc.text(DRAFT_MARK, PAGE_W / 2 - half, (TOP + BOTTOM) / 2 + half, { angle: 45 });
  doc.restoreGraphicsState();
}
