/**
 * What the finished report claims. It is kept for years and shown to the
 * regulator, so a list nobody uploaded, a search a person did by hand and a
 * report that was stopped have to be named as what they are, on screen and in
 * the PDF alike.
 */
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { readPdfPages } from '@/test/pdfText';
import type { AdverseMedia, ListResult, RiskReport } from '../../../../../../shared/compliance';
import { ReportSheets } from '../report/ReportDocument';
import { buildReportModel, reportFileName, type ReportModel } from '../report/reportModel';
import { buildReportPdf } from '../report/reportPdf';
import { liveConfig, person, record, report } from './b2Fixtures';

const framework = liveConfig().frameworks.individual;
const modelOf = (r: RiskReport) => buildReportModel(r, framework, person(), { record: record() });

const pdfOf = async (m: ReportModel) => {
  const doc = await buildReportPdf(m.report, framework, person(), { record: record() });
  return (await readPdfPages(doc.output('arraybuffer'))).join(' ').replace(/\s+/g, ' ');
};
const onScreen = (m: ReportModel) => {
  const { container } = render(<ReportSheets model={m} />);
  return container.textContent!.replace(/\s+/g, ' ');
};
const tile = (m: ReportModel, label: string) => m.tiles.find((t) => t.label === label);

const empty = (over: Partial<ListResult>): ListResult => ({
  listId: 'l3',
  name: 'Firm watchlist',
  type: 'internal',
  versionDate: '',
  entries: 0,
  hits: 0,
  ...over,
});

describe('a list that nobody has uploaded', () => {
  const base = report();
  const m = modelOf({
    ...base,
    screening: {
      ...base.screening!,
      lists: [
        ...base.screening!.lists,
        empty({}),
        empty({ listId: 'l4', name: 'Curated media', type: 'other' }),
      ],
    },
  });

  it('is not reported as a list without a match', async () => {
    expect(m.lists.map((l) => [l.name, l.result, l.tone])).toEqual([
      ['UN Security Council consolidated list', 'No match', 'ok'],
      ['Domestic prominent influential persons', 'Possible match ruled out', 'ok'],
      ['Firm watchlist', 'Not checked: no entries', 'warn'],
      ['Curated media', 'Not checked: no entries', 'warn'],
    ]);
    const said =
      'against 2 lists; 2 lists had no entries, so nothing was compared with them. Every possible match was decided by a person.';
    expect(m.screeningNote).toContain(said);
    expect(onScreen(m)).toContain(said);
    expect(await pdfOf(m)).toContain(said);
  });

  it('leaves the sanctions check open when it was the only sanctions list', () => {
    expect(tile(m, 'Sanctions')).toMatchObject({ value: 'Clear', tone: 'ok' });
    const none = modelOf({
      ...base,
      screening: { ...base.screening!, hits: [], lists: [empty({ type: 'sanctions' })] },
    });
    expect(tile(none, 'Sanctions')).toMatchObject({ value: 'Not screened', tone: 'warn' });
    expect(none.screeningNote).toMatch(/against no list, because none had any entries\.$/);
  });

  it('counts no decision that is still open', () => {
    const open = modelOf({
      ...base,
      screening: {
        ...base.screening!,
        hits: base.screening!.hits.map((h) => ({ ...h, decision: 'open' as const, decidedBy: '' })),
      },
    });
    expect(open.screeningNote).toContain('1 possible match is still waiting for a decision.');
    expect(open.screeningNote).not.toContain('decided by a person');
  });
});

describe('an adverse media search done by hand', () => {
  const byHand = (over: Partial<AdverseMedia>): AdverseMedia => ({
    status: 'done',
    skipReason: 'Searched by hand: News24 and the court roll, one judgment for debt',
    ranAt: '2026-11-20T09:20:00Z',
    ranBy: 'Tebogo Sithole',
    findings: [],
    error: '',
    ...over,
  });

  it('is told in the words of whoever did it, not as an AI search that found nothing', async () => {
    const m = modelOf(report({ adverseMedia: byHand({}) }));
    expect(tile(m, 'Adverse media')).toEqual({
      label: 'Adverse media',
      value: 'Searched by hand',
      tone: 'na',
    });
    expect(m.media).toMatchObject({
      status: 'Searched by hand',
      note: 'By Tebogo Sithole on 20 Nov 2026: News24 and the court roll, one judgment for debt',
    });
    for (const text of [onScreen(m), await pdfOf(m)]) {
      expect(text).toContain('News24 and the court roll, one judgment for debt');
      expect(text).not.toContain('AI-assisted');
      expect(text).not.toContain('Nothing found');
      expect(text).not.toContain('Nothing adverse');
    }
  });

  it('is clear when the person said so', () => {
    const m = modelOf(report({ adverseMedia: byHand({ outcome: 'clear' }) }));
    expect(tile(m, 'Adverse media')).toMatchObject({ value: 'Nothing adverse', tone: 'ok' });
    expect(m.media!.status).toBe('Searched by hand, nothing adverse found');
  });

  it('is relevant when they said that, and names the result once', () => {
    const m = modelOf(
      report({
        adverseMedia: byHand({
          outcome: 'relevant',
          findings: [
            {
              id: 'by-hand',
              title: 'Found in a search by hand',
              source: 'Own search',
              date: '',
              url: '',
              summary: 'News24 and the court roll, one judgment for debt',
              aiView: 'by_hand',
              decision: 'relevant',
              decidedBy: 'Tebogo Sithole',
            },
          ],
        }),
      }),
    );
    expect(tile(m, 'Adverse media')).toMatchObject({ value: '1 relevant', tone: 'warn' });
    expect(m.media!.status).toBe('Searched by hand, something relevant found');
    expect(m.media!.note).toBe('By Tebogo Sithole on 20 Nov 2026.');
    expect(m.media!.findings).toEqual([
      {
        source: 'Own search',
        what: 'Found in a search by hand. News24 and the court roll, one judgment for debt',
        aiView: 'Found by hand',
        decision: 'Relevant · Tebogo Sithole',
      },
    ]);
  });
});

describe('a report that was stopped', () => {
  const base = report();
  const stopped = modelOf(
    report({
      status: 'stopped',
      answers: {},
      score: null,
      scoreBand: null,
      band: null,
      manualBand: '',
      finalisedAt: '',
      finalisedBy: '',
      approvedAt: '',
      approvedBy: '',
      nextReviewOn: '',
      screening: {
        ...base.screening!,
        hits: base.screening!.hits.map((h) => ({
          ...h,
          listId: 'l1',
          listType: 'sanctions' as const,
          decision: 'confirmed' as const,
        })),
      },
    }),
  );

  it('claims no rating, no due diligence level and no answers', async () => {
    expect(stopped.outcome[1]).toEqual({
      label: 'Due diligence applied',
      value: 'None',
      detail: 'No rating took effect, so no level of due diligence applies.',
    });
    expect(tile(stopped, 'Politically exposed')).toEqual({
      label: 'Politically exposed',
      value: 'Not answered',
      tone: 'na',
    });
    expect(stopped.totals).toMatchObject({ fromScore: 'None', final: 'None' });
    for (const text of [onScreen(stopped), await pdfOf(stopped)]) {
      expect(text).toContain('No risk question was answered.');
      expect(text).toContain('No rating was given.');
      expect(text).not.toContain('lowest-risk range');
      expect(text).not.toMatch(/no rating rating/i);
    }
  });

  it('still says of a rated report what its rating requires', () => {
    const m = modelOf(report());
    expect(m.requirementsIntro).toMatch(
      /^What a high rating requires, and whether it is on file\. \d+ of \d+ required items are met\.$/,
    );
    expect(tile(m, 'Politically exposed')).toMatchObject({ value: 'No', tone: 'ok' });
  });
});

describe('the file name of the PDF', () => {
  it('leaves no gap where a sign was taken out', () => {
    const m = modelOf(report());
    expect(reportFileName({ ...m, name: 'Nkosi & Sons "Family" Trust' })).toBe(
      'Risk report RR-2026-0042 Nkosi Sons Family Trust.pdf',
    );
  });
});

describe('the lists on screen', () => {
  it('shows the result of each list beside its name', () => {
    const base = report();
    render(
      <ReportSheets
        model={modelOf({
          ...base,
          screening: { ...base.screening!, lists: [...base.screening!.lists, empty({})] },
        })}
      />,
    );
    const table = screen.getByRole('table', { name: 'Lists screened' });
    const row = within(table).getByRole('row', { name: /Firm watchlist/ });
    expect(row.textContent).toContain('Not checked: no entries');
  });
});
