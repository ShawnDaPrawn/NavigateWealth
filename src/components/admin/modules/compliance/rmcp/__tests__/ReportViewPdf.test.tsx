import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyAdverseMedia, emptyIdentity } from '../../../../../../shared/compliance';
import { loadReportLogo } from '../report/logo';
import { buildReportModel, maskIdNumber, reportFileName } from '../report/reportModel';
import { buildReportPdf, pdfSafe } from '../report/reportPdf';
import { liveConfig, person, record, report, staffPerson, staffReport } from './b2Fixtures';

const config = liveConfig();
const individual = config.frameworks.individual;
const staff = config.frameworks.staff;

/** A 1×1 PNG. */
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('buildReportModel', () => {
  it('describes a finalised client report', () => {
    const m = buildReportModel(report(), individual, person(), {
      record: record(),
      retentionYears: 7,
      adviserName: 'Tebogo Sithole',
    });
    expect(m.staff).toBe(false);
    expect(m.eyebrow).toBe('Client risk report');
    expect(m.bandLabel).toBe('High risk');
    expect(m.score).toBe(41);
    expect(m.subtitle).toContain('adviser Tebogo Sithole');
    expect(m.subtitle).toContain('ID 800101');
    expect(m.subtitle).not.toContain('8001015009087');
    expect(m.summary).toContain('raised to high by Shawn Francisco');
    expect(m.totals.final).toBe('High (raised)');
    expect(m.outcome[0].value).toBe('Approved with enhanced measures');
    expect(m.outcome[2].value).toBe('21 Nov 2027');
    expect(m.tiles.map((t) => t.label)).toEqual([
      'Identity',
      'Address',
      'Sanctions',
      'Politically exposed',
      'Adverse media',
    ]);
    expect(m.tiles.find((t) => t.label === 'Sanctions')?.value).toBe('Clear');
    expect(m.factors.flatMap((f) => f.questions)).toHaveLength(
      individual.factors.flatMap((f) => f.questions).length,
    );
    expect(m.drivers.length).toBeGreaterThan(0);
    expect(m.lists).toHaveLength(2);
    expect(m.lists[0]).toMatchObject({
      version: '18 Nov 2026',
      entries: '1 012',
      result: 'No match',
    });
    expect(m.lists[1].result).toBe('Possible match ruled out');
    expect(m.decisions[0]).toMatchObject({
      decision: 'Not the same person: ruled out',
      reason: 'Date of birth differs by 14 years',
      by: 'Tebogo Sithole, 20 Nov 2026',
      similarity: '91%',
    });
    expect(m.media?.status).toBe('1 result reviewed');
    expect(m.media?.findings[0].decision).toBe('Not relevant · Tebogo Sithole');
    expect(m.identityNote).toContain('Home Affairs link is not connected');
    expect(m.relationship[0].value).toBe('Retirement planning');
    expect(m.requirements.find((r) => r.id === 'sof')?.evidenceText).toContain('Salary');
    expect(m.signatures[1]).toMatchObject({
      name: 'Shawn Francisco',
      line: 'Approved · 21 Nov 2026',
    });
    expect(m.history[0].what).toContain('Approved');
    expect(m.recordKeeping).toContain('at least 7 years');
    expect(m.legalBasis).toContain('section 42');
    expect(m.competence).toEqual([]);
  });

  it('describes a staff screening report under Directive 8', () => {
    const m = buildReportModel(staffReport(), staff, staffPerson());
    expect(m.staff).toBe(true);
    expect(m.eyebrow).toBe('Staff screening report');
    expect(m.media).toBeNull();
    expect(m.relationship).toEqual([]);
    expect(m.competence.length).toBeGreaterThan(0);
    expect(m.outcome[0].value).toBe('Screening complete');
    expect(m.outcome[1].label).toBe('Screening level');
    expect(m.tiles.map((t) => t.label)).toContain('Criminal record');
    expect(m.legalBasis).toContain('FIC Directive 8');
    expect(m.recordKeeping).toContain('at least 5 years after employment ends');
    expect(m.declaration).toContain('honesty, integrity or competence');
    expect(m.signatures[1].name).toBe('No further approval needed');
    expect(m.subtitle).toContain('Financial adviser');
  });

  it('describes a report that is waiting for approval', () => {
    const m = buildReportModel(
      report({ status: 'awaiting_approval', approvedAt: '', approvedBy: '', nextReviewOn: '' }),
      individual,
      null,
    );
    expect(m.name).toBe('Thandi Nkosi');
    expect(m.outcome[0].value).toBe('Awaiting approval');
    expect(m.outcome[2].value).toBe('Set on approval');
    expect(m.signatures[1].name).toBe('Awaiting approval');
    expect(m.requirements.find((r) => r.id === 'approve')?.evidenceText).toBe(
      'Waiting for approval',
    );
  });

  it('describes a stopped report without a rating', () => {
    const base = report();
    const m = buildReportModel(
      report({
        status: 'stopped',
        score: null,
        scoreBand: null,
        band: null,
        manualBand: '',
        approvedAt: '',
        nextReviewOn: '',
        screening: base.screening && {
          ...base.screening,
          hits: [
            {
              ...base.screening.hits[0],
              listId: 'l1',
              listType: 'sanctions',
              decision: 'confirmed',
            },
            { ...base.screening.hits[0], id: 'h2', decision: 'open', decidedBy: '', reason: '' },
          ],
        },
      }),
      individual,
      person(),
    );
    expect(m.summary).toContain('stopped because a sanctions match was confirmed');
    expect(m.outcome[0].value).toBe('Report stopped');
    expect(m.outcome[2].value).toBe('None');
    expect(m.tiles.find((t) => t.label === 'Sanctions')).toMatchObject({
      value: 'Match confirmed',
      tone: 'bad',
    });
    expect(m.lists[0]).toMatchObject({ result: 'Match confirmed', tone: 'bad' });
    expect(m.lists[1].result).toBe('Waiting for a decision');
    expect(m.decisions.map((d) => d.decision)).toEqual([
      'Same person: match confirmed',
      'Waiting for a decision',
    ]);
    expect(m.decisions[1].by).toBe('–');
    expect(m.declaration).toContain('was not signed off');
    expect(m.signatures[1].name).toBe('Not approved');
  });

  it('copes with a report that has nothing on it yet', () => {
    const m = buildReportModel(
      report({
        answers: {},
        identity: emptyIdentity(),
        screening: null,
        adverseMedia: emptyAdverseMedia(),
        score: null,
        scoreBand: null,
        band: null,
        manualBand: '',
        note: '',
        approvedAt: '',
        history: [],
      }),
      individual,
      person({ idNumber: '' }),
    );
    expect(m.band).toBe('low');
    expect(m.drivers).toEqual([]);
    expect(m.screeningNote).toBe('Screening was not run on this report.');
    expect(m.tiles.find((t) => t.label === 'Identity')?.value).toBe('Not verified');
    expect(m.tiles.find((t) => t.label === 'Sanctions')?.value).toBe('Not screened');
    expect(m.media?.status).toBe('Not run');
    expect(m.identity.find((p) => p.label === 'Checked')?.value).toBe('Not yet');
    expect(m.outcome[0].value).toBe('Relationship approved');
    expect(m.factors[0].questions[0].answer).toBe('Not answered');
  });

  it('words each adverse media outcome', () => {
    const skipped = buildReportModel(
      report({
        manualBand: '',
        band: 'medium',
        adverseMedia: {
          ...emptyAdverseMedia(),
          status: 'skipped',
          skipReason: 'Low value',
          ranBy: 'Tebogo Sithole',
        },
      }),
      individual,
      person(),
    );
    expect(skipped.media?.status).toBe('Skipped');
    expect(skipped.media?.note).toContain('Skipped by Tebogo Sithole: Low value');

    const unavailable = buildReportModel(
      report({ adverseMedia: { ...emptyAdverseMedia(), status: 'unavailable', error: 'No key' } }),
      individual,
      person(),
    );
    expect(unavailable.media?.note).toBe('The check could not run: No key');

    const base = report();
    const relevant = buildReportModel(
      report({
        manualBand: '',
        approvedAt: '',
        adverseMedia: {
          ...base.adverseMedia,
          findings: [
            { ...base.adverseMedia.findings[0], aiView: 'relevant', decision: 'relevant' },
            { ...base.adverseMedia.findings[0], id: 'm2', aiView: 'not_adverse', decision: '' },
            { ...base.adverseMedia.findings[0], id: 'm3', aiView: 'possibly', decision: '' },
          ],
        },
      }),
      individual,
      person(),
    );
    expect(relevant.summary).toContain('A relevant adverse media result makes the rating high.');
    expect(relevant.totals.overrides).toBe('Relevant adverse media result');
    expect(relevant.media?.findings.map((f) => f.decision)).toEqual([
      'Relevant · Tebogo Sithole',
      'No decision needed',
      'Waiting for a decision',
    ]);
    expect(relevant.tiles.find((t) => t.label === 'Adverse media')?.value).toBe('1 relevant');
  });

  it('marks a confirmed politically exposed person', () => {
    const base = report();
    const m = buildReportModel(
      report({
        screening: base.screening && {
          ...base.screening,
          hits: [{ ...base.screening.hits[0], decision: 'confirmed' }],
        },
        identity: {
          ...base.identity,
          idType: 'passport',
          idNumber: 'A1234',
          notes: 'Seen at the office',
        },
      }),
      individual,
      person(),
    );
    expect(m.outcome[0].value).toBe('Approved by senior management');
    expect(m.tiles.find((t) => t.label === 'Politically exposed')?.value).toBe('Yes');
    expect(m.lists[1]).toMatchObject({ result: 'Match confirmed', tone: 'warn' });
    expect(m.identity.map((p) => p.label)).toContain('Passport number');
    expect(m.identity.map((p) => p.label)).toContain('Notes');
  });

  it('masks ID numbers and names the file', () => {
    expect(maskIdNumber('')).toBe('');
    expect(maskIdNumber('12345')).toBe('12345');
    expect(maskIdNumber('8001015009087')).toMatch(/^800101 /);
    expect(reportFileName({ report: report(), name: 'Thandi/Nkosi: "x"' })).toBe(
      'Risk report RR-2026-0042 ThandiNkosi x.pdf',
    );
  });
});

describe('buildReportPdf', () => {
  it('swaps what the built-in fonts cannot draw', () => {
    expect(pdfSafe('‘a’ “b” – — • … c d e')).toBe('\'a\' "b" - - * ... c d e');
    expect(pdfSafe('Zoë ✓ café\tx\ny \u0007')).toBe('Zoë  café\tx\ny ');
  });

  it('builds an A4 client report with a running header and footer', async () => {
    const doc = await buildReportPdf(report(), individual, person(), {
      record: record(),
      retentionYears: 7,
      adviserName: 'Tebogo Sithole',
    });
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThanOrEqual(4);
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(210, 0);
    expect(doc.internal.pageSize.getHeight()).toBeCloseTo(297, 0);
    const text = doc.output();
    expect(text).toContain('Confidential');
    expect(text).toContain(`Page 1 of ${pages}`);
    expect(text).toContain(`Page ${pages} of ${pages}`);
    expect(text).toContain('RMCP version 3.2');
    expect(text).toContain('RR-2026-0042');
    expect(text).toContain('Thandi Nkosi');
    // No logo was given, so the name is set in type.
    expect(text).toContain('Navigate Wealth');
    expect(text).toContain('UN Security Council consolidated list');
    expect(text).toContain('Thandiwe Nkosi');
    expect(text).not.toContain('8001015009087');
  });

  it('draws the logo when one is given and survives an unreadable one', async () => {
    const withLogo = await buildReportPdf(report(), individual, person(), { logo: PIXEL });
    expect(withLogo.output()).toContain('/Subtype /Image');
    const broken = await buildReportPdf(report(), individual, person(), { logo: 'not-an-image' });
    expect(broken.output()).not.toContain('/Subtype /Image');
    expect(broken.getNumberOfPages()).toBeGreaterThanOrEqual(4);
  });

  it('builds the staff variant', async () => {
    const doc = await buildReportPdf(staffReport(), staff, staffPerson());
    const text = doc.output();
    expect(text).toContain('FIC Directive 8');
    expect(text).toContain('RR-2026-0050');
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
  });

  it('builds a report with no screening, media results or history', async () => {
    const doc = await buildReportPdf(
      report({
        status: 'stopped',
        screening: null,
        adverseMedia: emptyAdverseMedia(),
        history: [],
        note: '',
        answers: {},
      }),
      individual,
      null,
    );
    expect(doc.output()).toContain('Screening was not run on this report.');
  });
});

describe('loadReportLogo', () => {
  const RealImage = globalThis.Image;
  afterEach(() => {
    globalThis.Image = RealImage;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  class FakeImage {
    static outcome: 'load' | 'error' | 'never' = 'load';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      const { outcome } = FakeImage;
      queueMicrotask(() => {
        if (outcome === 'load') this.onload?.();
        if (outcome === 'error') this.onerror?.();
      });
    }
  }
  const useFakeImage = (outcome: typeof FakeImage.outcome) => {
    FakeImage.outcome = outcome;
    globalThis.Image = FakeImage as unknown as typeof Image;
  };

  it('rasterises the logo to a PNG', async () => {
    useFakeImage('load');
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA');
    expect(await loadReportLogo()).toBe('data:image/png;base64,AA');
    expect(drawImage).toHaveBeenCalled();
  });

  it('gives nothing when the browser cannot draw it', async () => {
    useFakeImage('load');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(await loadReportLogo()).toBeNull();

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('tainted');
    });
    expect(await loadReportLogo()).toBeNull();

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:,');
    expect(await loadReportLogo()).toBeNull();
  });

  it('gives nothing when the file does not load', async () => {
    useFakeImage('error');
    expect(await loadReportLogo('/missing.svg')).toBeNull();
  });

  it('gives up after four seconds', async () => {
    vi.useFakeTimers();
    useFakeImage('never');
    const pending = loadReportLogo();
    await vi.advanceTimersByTimeAsync(4100);
    expect(await pending).toBeNull();
  });

  it('gives nothing when images are not available at all', async () => {
    globalThis.Image = class {
      constructor() {
        throw new Error('no images');
      }
    } as unknown as typeof Image;
    expect(await loadReportLogo()).toBeNull();
  });
});
