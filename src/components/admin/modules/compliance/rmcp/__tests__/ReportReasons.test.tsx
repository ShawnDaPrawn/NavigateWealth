/**
 * A finished report says why the rating is what it is, and shows what it
 * rests on: for a colleague as for a client, and on paper as on the screen.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils';
import {
  mediaByPerson,
  scoreAnswers,
  type RiskReport,
  type RmcpFramework,
} from '../../../../../../shared/compliance';
import { buildReportModel } from '../report/reportModel';
import { buildReportPdf } from '../report/reportPdf';
import { ReviewStep } from '../wizard/ReviewStep';
import { ScorePanel } from '../wizard/ScorePanel';
import { fakePages, liveConfig, person, report, staffPerson, staffReport } from './b2Fixtures';
import { completeCompany, lowestAnswers, makeRelated } from './entityFixtures';

const config = liveConfig();
const { individual, staff, company } = config.frameworks;

const found = mediaByPerson(
  {
    action: 'manual',
    outcome: 'relevant',
    reason: 'News24: a ruling of the FAIS Ombud names them.',
  },
  'Shawn Francisco',
).media;

/** The answers of a report with some of them changed, by the words of the answer. */
const answered = (framework: RmcpFramework, base: RiskReport['answers'], ...labels: string[]) => {
  const answers = { ...base };
  for (const { id, answers: options } of framework.factors.flatMap((f) => f.questions)) {
    const chosen = options.findIndex((a) => labels.includes(a.label));
    if (chosen >= 0) answers[id] = chosen;
  }
  return answers;
};
/** Zero for every question: the first answer is the one without points. */
const lowest = Object.fromEntries(
  individual.factors.flatMap((f) => f.questions).map((q) => [q.id, 0]),
);
const EXPOSED = 'Domestic politically exposed person';

/** A finished report on a client, rated by the rules alone. */
const rated = (over: Partial<RiskReport>) =>
  report({ manualBand: '', note: '', answers: lowest, ...over });
const model = (over: Partial<RiskReport>) => buildReportModel(rated(over), individual, person());

/** What the PDF prints, piece by piece: a long text is drawn line by line. */
const drawn = async (...args: Parameters<typeof buildReportPdf>) =>
  [...(await buildReportPdf(...args)).output().matchAll(/\(((?:\\.|[^\\()])*)\) Tj/g)].map(
    (m) => m[1],
  );

describe('a report on a colleague', () => {
  it('shows what the search in the news came to', async () => {
    const screened = staffReport({ adverseMedia: found, band: 'high' });
    const m = buildReportModel(screened, staff, staffPerson());
    expect(m.tiles.find((t) => t.label === 'Adverse media')?.value).toBe('1 relevant');
    expect(m.media.status).toBe('Searched by hand, something relevant found');
    expect(m.media.findings[0].what).toContain('a ruling of the FAIS Ombud names them');

    const text = (await drawn(screened, staff, staffPerson())).join(' ');
    expect(text).toContain('a ruling of the FAIS Ombud names them');
  });

  it('says that the search was skipped, and why', () => {
    const { media } = mediaByPerson({ action: 'skip', reason: 'An intern' }, 'Shawn Francisco');
    const m = buildReportModel(staffReport({ adverseMedia: media }), staff, staffPerson());
    expect(m.media.status).toBe('Skipped');
    expect(m.media.note).toContain('Skipped by Shawn Francisco: An intern');
  });

  it('does not call a colleague unexposed who said that they are', () => {
    const answers = answered(staff, staffReport().answers, 'Yes');
    const m = buildReportModel(staffReport({ answers }), staff, staffPerson());
    expect(m.tiles.find((t) => t.label === 'Politically exposed')).toMatchObject({
      value: 'Yes',
      tone: 'warn',
    });
  });

  it('speaks of no concerns only where there are none', () => {
    const detail = (over: Partial<RiskReport>) =>
      buildReportModel(staffReport(over), staff, staffPerson()).outcome[0].detail;
    expect(detail({})).toBe('No concerns recorded about competence or integrity.');
    expect(detail({ band: 'medium', scoreBand: 'medium', score: 34 })).not.toContain('No concerns');
  });
});

describe('why a rating is higher than its score', () => {
  it('names the answer that keeps it at Medium', () => {
    const m = model({
      answers: answered(individual, lowest, EXPOSED),
      band: 'medium',
      score: 5,
      scoreBand: 'low',
    });
    expect(m.summary).toContain('at least medium because of: domestic politically exposed person');
    expect(m.totals.overrides).toBe(EXPOSED);
  });

  it('names what makes it High, not an answer that asks for Medium', () => {
    const m = model({
      answers: answered(individual, lowest, EXPOSED),
      adverseMedia: found,
      band: 'high',
      score: 5,
      scoreBand: 'low',
    });
    expect(m.summary).toContain('A relevant adverse media result makes the rating high.');
    expect(m.summary).not.toContain('at least medium');
    expect(m.totals.overrides).toBe('Relevant adverse media result');
  });

  it('writes an answer into a sentence without spoiling its abbreviations', () => {
    const m = model({
      answers: answered(individual, lowest, 'A FATF high-risk (call for action) country'),
      band: 'high',
      score: 12,
      scoreBand: 'low',
    });
    expect(m.summary).toContain(' a FATF high-risk (call for action) country.');
  });

  it('names a confirmed match when the answer was No', () => {
    const { screening } = report();
    const m = model({
      screening: screening && {
        ...screening,
        hits: screening.hits.map((h) => ({ ...h, decision: 'confirmed' as const })),
      },
      band: 'medium',
      score: 0,
      scoreBand: 'low',
    });
    expect(m.totals.overrides).toBe('Confirmed match on a list of politically exposed people');
  });

  it('gives one reason once, when the answer and the list say the same', () => {
    const { screening } = report();
    const hits = screening?.hits.map((h) => ({ ...h, decision: 'confirmed' as const })) ?? [];
    const m = model({
      answers: answered(individual, lowest, EXPOSED),
      screening: screening && { ...screening, hits },
      band: 'medium',
      score: 5,
      scoreBand: 'low',
    });
    expect(m.totals.overrides).toBe(EXPOSED);
  });

  it('says nothing of a rule that changed nothing', () => {
    expect(model({ band: 'low', score: 0, scoreBand: 'low' }).totals.overrides).toBe('None');
    const m = model({
      answers: answered(individual, lowest, EXPOSED),
      band: 'medium',
      score: 40,
      scoreBand: 'medium',
    });
    expect(m.totals.overrides).toBe('None');
  });

  it('is told the same way before the report is signed', () => {
    // A foreign politically exposed person behind it makes the company High. Its
    // answer about verification asks for Medium only.
    const entity = completeCompany({
      relatedPersons: [
        makeRelated({
          roles: ['director'],
          pep: true,
          pepCategory: 'Foreign politically exposed person',
        }),
      ],
    });
    const draft = report({
      status: 'draft',
      subjectKind: 'company',
      manualBand: '',
      band: null,
      score: null,
      scoreBand: null,
      answers: answered(
        company,
        lowestAnswers(config, 'company'),
        'Identified, verification outstanding for some',
      ),
    });
    expect(scoreAnswers(company, draft.answers).band).toBe('medium');
    render(
      <>
        <ScorePanel report={draft} framework={company} entity={entity} />
        <ReviewStep
          report={draft}
          framework={company}
          entity={entity}
          settings={config.settings}
          access={{
            canCreate: true,
            canEdit: true,
            canDelete: true,
            canApprove: true,
          }}
          person={null}
          pages={fakePages()}
          flush={async () => true}
          readOnly={false}
          confirmed={false}
          blockers={[]}
          onConfirmed={() => undefined}
          onManualBand={() => undefined}
          onNote={() => undefined}
          goTo={() => undefined}
        />
      </>,
    );
    expect(
      screen.getByText(
        'Rated High whatever the score: a foreign politically exposed person behind the entity.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/at least Medium whatever/)).toBeNull();
    expect(
      screen.getByText(/The score alone gives Low, and a politically exposed person raises it\./),
    ).toBeTruthy();
  });
});

describe('the PDF', () => {
  it('prints a value to its end', async () => {
    const lines = await drawn(
      rated({
        answers: answered(individual, lowest, EXPOSED),
        pepCategory: EXPOSED,
        adverseMedia: found,
        band: 'high',
        score: 5,
        scoreBand: 'low',
      }),
      individual,
      person(),
    );
    // "Yes: Domestic politically exposed person" in a tile, and the override in the totals.
    const at = lines.findIndex((line) => line.startsWith('Yes: '));
    expect(lines.slice(at, at + 4).join(' ')).toContain('Yes: Domestic politically exposed person');
    const totals = lines.lastIndexOf('OVERRIDES');
    expect(lines.slice(totals, totals + 4).join(' ')).toContain('Relevant adverse media result');
  });
});
