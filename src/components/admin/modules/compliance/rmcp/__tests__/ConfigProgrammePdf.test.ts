import { describe, expect, it } from 'vitest';
import type { jsPDF } from 'jspdf';
import {
  DRAFT_MARK,
  buildProgrammePdf,
  programmeFileName,
  programmeStatus,
} from '../config/programmePdf';
import { pdfLetters } from '@/shared/formatting/pdfLetters';
import { VERSIONS, draftConfig, liveConfig } from './ConfigHarness';

/** A 1×1 PNG. */
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** Every string the PDF draws, in order, one per page. Wrapped lines are joined by a space. */
function pagesOf(doc: jsPDF): string[] {
  // Read as the built-in fonts store text: a ’ is one byte there.
  const raw = new TextDecoder('windows-1252').decode(doc.output('arraybuffer'));
  const count = doc.getNumberOfPages();
  // Each page's content is one stream; the strings sit in `(…) Tj` operators.
  const streams = raw.split(/\bstream\n/).slice(1);
  const pages = streams
    .map((s) => s.slice(0, s.indexOf('endstream')))
    .filter((s) => s.includes(' Tj'))
    .map((s) =>
      [...s.matchAll(/\(((?:\\.|[^\\()])*)\) Tj/g)]
        .map((m) => m[1].replace(/\\([()\\])/g, '$1'))
        .join(' '),
    );
  expect(pages).toHaveLength(count);
  return pages;
}
const textOf = (doc: jsPDF) => pagesOf(doc).join(' ');
const occurrences = (text: string, part: string) => text.split(part).length - 1;

describe('programmeStatus and programmeFileName', () => {
  it('names the file by version, and marks a draft', () => {
    expect(programmeFileName(liveConfig({ version: '3.2' }))).toBe('Navigate-Wealth-RMCP-v3.2.pdf');
    expect(programmeFileName(draftConfig({ version: '3.3' }))).toBe(
      'Navigate-Wealth-RMCP-v3.3-draft.pdf',
    );
    expect(programmeFileName(liveConfig({ version: '0.9', status: 'replaced' }))).toBe(
      'Navigate-Wealth-RMCP-v0.9.pdf',
    );
    expect(programmeFileName(liveConfig({ version: ' 2/1 beta ' }))).toBe(
      'Navigate-Wealth-RMCP-v2-1-beta.pdf',
    );
  });

  it('treats anything without an approval as a draft', () => {
    expect(programmeStatus(liveConfig())).toBe('live');
    expect(programmeStatus(liveConfig({ status: 'replaced' }))).toBe('replaced');
    expect(programmeStatus(draftConfig())).toBe('draft');
    expect(programmeStatus(liveConfig({ approvedAt: '' }))).toBe('draft');
  });
});

describe('buildProgrammePdf', () => {
  it('writes out the live version: every part, from the configuration', async () => {
    const config = liveConfig({ version: '3.2' });
    config.settings = {
      ...config.settings,
      approver: 'Shawn Francisco',
      complianceOfficer: 'Naledi Khumalo',
      deputy: 'Tebogo Sithole',
      retentionYears: 7,
      matchThreshold: 88,
      trainingMonths: 12,
      staffScreeningMonths: 24,
    };
    const doc = await buildProgrammePdf(config, { versions: VERSIONS, generatedOn: '2026-11-29' });
    expect(doc.getNumberOfPages()).toBeGreaterThan(3);
    const pages = pagesOf(doc);
    const text = pages.join(' ');

    // Title page.
    expect(pages[0]).toContain('Risk Management and');
    expect(pages[0]).toContain('Compliance Programme');
    expect(pages[0]).toContain('3.2');
    expect(pages[0]).toContain('Live');
    expect(pages[0]).toContain('Shawn Francisco');
    expect(pages[0]).toContain('1 Oct 2026');
    expect(pages[0]).toContain('1 Oct 2027');
    expect(pages[0]).toContain('29 Nov 2026');

    // The order of the on-screen document.
    const order = [
      'Purpose and scope',
      'Who is responsible',
      'Our business risk assessment',
      'How we rate individual clients',
      'How we rate staff members',
      'Changing a rating by hand',
      'Sanctions and politically exposed persons',
      'Ongoing monitoring',
      'Version history',
      'Approval and review',
    ];
    const body = pages.slice(1).join(' ');
    const at = order.map((heading) => body.indexOf(heading));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);

    // Who is responsible.
    expect(text).toContain('Naledi Khumalo');
    expect(text).toContain('Tebogo Sithole');

    // Business risk assessment.
    expect(text).toContain(pdfLetters(config.businessRisk[0].area));

    // Every live account type: factors, a question with its answers, points and flags.
    const individual = config.frameworks.individual;
    const factor = individual.factors[0];
    expect(text).toContain(`${factor.name} (${factor.weight}% of the score)`);
    const question = factor.questions[0];
    expect(text).toContain(pdfLetters(`1. ${question.text}`).slice(0, 40));
    expect(text).toContain(pdfLetters(question.answers[0].label).slice(0, 30));
    expect(text).toContain('Always High');
    expect(text).toContain('At least Medium');
    const lastStaffQuestion = config.frameworks.staff.factors.flatMap((f) => f.questions).at(-1);
    expect(text).toContain(pdfLetters(lastStaffQuestion?.text ?? '').slice(0, 30));

    // Ratings, requirements with their basis, and override rules.
    expect(text).toContain(pdfLetters(individual.bandRules.high.dueDiligence));
    expect(text).toContain(`${individual.mediumFrom}–${individual.highFrom - 1}`);
    expect(text).toContain(`${individual.bandRules.high.reviewMonths} months`);
    const requirement = individual.requirements[0];
    expect(text).toContain(pdfLetters(requirement.name).slice(0, 30));
    expect(text).toContain(pdfLetters(requirement.basis));
    expect(text).toContain(pdfLetters(individual.overrides[0].when).slice(0, 30));

    // Screening, reporting, records, training.
    expect(text).toContain('88% similarity');
    expect(text).toContain('15 business days');
    expect(text).toContain('s28A');
    expect(text).toContain('for 7 years');
    expect(text).toContain('every 24 months');

    // Version history and approval block.
    expect(text).toContain('First version.');
    expect(text).toContain('0.9');
    expect(text).toContain('Signature');
    expect(text).toContain('was approved in the compliance system by Shawn Francisco');

    // Running header and footer on every page.
    pages.forEach((page, i) => {
      expect(page).toContain('RMCP version 3.2');
      expect(page).toContain('Confidential');
      expect(page).toContain(`Page ${i + 1} of ${pages.length}`);
      expect(page).not.toContain(DRAFT_MARK);
    });
  });

  it('leaves out account types that are not live', async () => {
    const config = liveConfig();
    config.frameworks.company.status = 'draft';
    config.frameworks.trust.status = 'draft';
    const text = textOf(await buildProgrammePdf(config));
    expect(text).toContain('How we rate individual clients');
    expect(text).toContain('How we rate staff members');
    expect(text).not.toContain('How we rate companies');
    expect(text).not.toContain('How we rate trusts');
    expect(text).not.toContain('Companies');
    expect(text).not.toContain('Trusts');

    const staffOff = liveConfig();
    staffOff.frameworks = {
      ...staffOff.frameworks,
      staff: { ...staffOff.frameworks.staff, status: 'draft' },
      company: { ...staffOff.frameworks.company, status: 'live' },
    };
    const other = textOf(await buildProgrammePdf(staffOff));
    expect(other).not.toContain('How we rate staff members');
    expect(other).toContain('How we rate companies');
  });

  it('marks a version that is not approved on every page', async () => {
    const doc = await buildProgrammePdf(draftConfig({ version: '1.1' }), { versions: VERSIONS });
    const pages = pagesOf(doc);
    for (const page of pages) {
      // The diagonal mark and the running header; the footer says it too.
      expect(occurrences(page, DRAFT_MARK)).toBeGreaterThanOrEqual(3);
      expect(page).toContain('Not in force.');
    }
    expect(pages[0]).toContain('has not been approved under section 42');
    expect(pages[0]).toContain('Not approved');
    const text = pages.join(' ');
    expect(text).toContain('This version has not been approved. The signature lines');
    // The draft joins the history it is not in yet.
    expect(text).toContain('1.1');
    expect(text).toContain('First version.');
  });

  it('says so when an old version is no longer in force, without the draft mark', async () => {
    const doc = await buildProgrammePdf(
      liveConfig({ version: '0.9', status: 'replaced', approvedAt: '2026-06-01T09:00:00.000Z' }),
      { versions: VERSIONS },
    );
    const pages = pagesOf(doc);
    expect(pages[0]).toContain('replaced by a later one and is no longer in force');
    for (const page of pages) {
      expect(page).toContain('Replaced');
      expect(page).not.toContain(DRAFT_MARK);
    }
  });

  it('does not claim automation that does not exist', async () => {
    const config = liveConfig();
    const text = textOf(await buildProgrammePdf(config));
    expect(text).toContain('Reviews are started ahead of the due date.');
    expect(text).toContain('Everyone is screened again when a list changes.');
    expect(text).toContain('not connected to Home Affairs');
    expect(text).toContain('is not fetched from its publisher');
    expect(text).toContain('The compliance officer makes sure the adviser knows');
    for (const claim of [
      'automatically',
      'the system screens',
      'the system notifies',
      'the system sends',
      'is notified',
      'are notified',
      'in real time',
      'nightly',
    ]) {
      expect(text.toLowerCase()).not.toContain(claim);
    }

    const off = liveConfig();
    off.automation = { ...off.automation, rescreenOnListChange: false };
    const offText = textOf(await buildProgrammePdf(off));
    expect(offText).not.toContain('Everyone is screened again when a list changes.');
    expect(offText).toContain(
      'The compliance officer decides when everyone is screened again after a list changes.',
    );
  });

  it('embeds the logo when it can, and carries the name in type when it cannot', async () => {
    const withLogo = await buildProgrammePdf(liveConfig(), { logo: PIXEL });
    expect(withLogo.output()).toContain('/Subtype /Image');
    const broken = await buildProgrammePdf(liveConfig(), { logo: 'not-an-image' });
    expect(broken.output()).not.toContain('/Subtype /Image');
    expect(pagesOf(broken)[1]).toContain('Navigate Wealth');
  });

  it('copes with a configuration that has almost nothing in it', async () => {
    const config = liveConfig({ businessRisk: [] });
    config.frameworks = {
      ...config.frameworks,
      individual: { ...config.frameworks.individual, requirements: [], overrides: [] },
    };
    config.settings = { ...config.settings, approver: '', complianceOfficer: '', deputy: '' };
    const text = textOf(await buildProgrammePdf(config));
    expect(text).toContain('No business risk areas are recorded in this version.');
    expect(text).toContain('No requirements are set for this account type.');
    expect(text).toContain('There are no override rules for this account type.');
    expect(text).toContain('Not set');
  });
});
