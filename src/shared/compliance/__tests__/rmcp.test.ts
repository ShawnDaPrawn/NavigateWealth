import { describe, expect, it } from 'vitest';
import {
  addMonths,
  bandForScore,
  isRaise,
  nextMinorVersion,
  requirementsForBand,
  scoreAnswers,
  validateRmcpConfig,
} from '../rmcp';
import { defaultRmcpConfig } from '../rmcpDefaults';

const config = defaultRmcpConfig();
const individual = config.frameworks.individual;
const lowest = Object.fromEntries(
  individual.factors.flatMap((f) => f.questions.map((q) => [q.id, 0])),
);

describe('the starting RMCP configuration', () => {
  it('is valid as it ships, for every account type', () => {
    expect(validateRmcpConfig(config)).toEqual([]);
  });

  it('starts as an unapproved draft, so nothing is scored before the firm signs it off', () => {
    expect(config.status).toBe('draft');
    expect(config.approvedBy).toBe('');
  });

  it('ships every framework live, companies and trusts included', () => {
    expect(config.frameworks.company.status).toBe('live');
    expect(config.frameworks.trust.status).toBe('live');
    expect(individual.status).toBe('live');
    expect(config.frameworks.staff.status).toBe('live');
  });

  it('hands out a fresh copy each time', () => {
    const other = defaultRmcpConfig();
    other.frameworks.individual.factors[0].weight = 99;
    expect(defaultRmcpConfig().frameworks.individual.factors[0].weight).toBe(20);
  });
});

describe('scoreAnswers', () => {
  it('scores the lowest answers as 0 and Low', () => {
    const score = scoreAnswers(individual, lowest);
    expect(score.total).toBe(0);
    expect(score.band).toBe('low');
    expect(score.answered).toBe(score.questions);
  });

  it('scores the highest answers as 100 and High', () => {
    const highest = Object.fromEntries(
      individual.factors.flatMap((f) =>
        f.questions.map((q) => [
          q.id,
          q.answers.reduce((best, a, i) => (a.points > q.answers[best].points ? i : best), 0),
        ]),
      ),
    );
    expect(scoreAnswers(individual, highest).total).toBe(100);
  });

  it('counts unanswered questions as not answered rather than as zero risk', () => {
    const score = scoreAnswers(individual, {});
    expect(score.answered).toBe(0);
    expect(score.questions).toBeGreaterThan(5);
  });

  it('rates a foreign politically exposed person High whatever the total', () => {
    const pep = individual.factors[0].questions[1];
    const foreign = pep.answers.findIndex((a) => a.alwaysHigh);
    const score = scoreAnswers(individual, { ...lowest, [pep.id]: foreign });
    expect(score.scoreBand).toBe('low');
    expect(score.band).toBe('high');
    expect(score.alwaysHigh).toHaveLength(1);
  });

  it('weights a factor by its share, not by how many questions it has', () => {
    const fw = structuredClone(individual);
    const factor = fw.factors[5];
    const worst = factor.questions[0].answers.length - 1;
    const before = scoreAnswers(fw, { [factor.questions[0].id]: worst }).total;
    factor.questions.push({
      id: 'extra',
      text: 'Extra',
      answers: [
        { label: 'No', points: 0 },
        { label: 'Yes', points: 10 },
      ],
    });
    const after = scoreAnswers(fw, { [factor.questions[0].id]: worst, extra: 1 }).total;
    expect(before).toBe(factor.weight);
    expect(after).toBe(factor.weight);
  });
});

describe('bands and requirements', () => {
  it('puts a score in the band its thresholds say', () => {
    expect(bandForScore(individual, individual.mediumFrom - 1)).toBe('low');
    expect(bandForScore(individual, individual.mediumFrom)).toBe('medium');
    expect(bandForScore(individual, individual.highFrom)).toBe('high');
  });

  it('asks for more as the rating rises', () => {
    const low = requirementsForBand(individual, 'low').filter((r) => r.need === 'required');
    const high = requirementsForBand(individual, 'high').filter((r) => r.need === 'required');
    expect(high.length).toBeGreaterThan(low.length);
    expect(high.map((r) => r.id)).toContain('approve');
    expect(low.map((r) => r.id)).not.toContain('approve');
  });

  it('knows a raise from a lowering', () => {
    expect(isRaise('low', 'high')).toBe(true);
    expect(isRaise('high', 'medium')).toBe(false);
    expect(isRaise('medium', 'medium')).toBe(false);
  });
});

describe('validateRmcpConfig', () => {
  it('refuses weights that do not add up to 100', () => {
    const broken = defaultRmcpConfig();
    broken.frameworks.individual.factors[0].weight = 5;
    expect(validateRmcpConfig(broken).join(' ')).toMatch(/weights add up to 85%/);
  });

  it('refuses to lower a requirement the Act sets for every rating', () => {
    const broken = defaultRmcpConfig();
    const statutory = broken.frameworks.individual.requirements.find((r) => r.statutory)!;
    statutory.low = 'optional';
    expect(validateRmcpConfig(broken).join(' ')).toMatch(/required by the Act/);
  });

  it('refuses a retention period shorter than the law allows', () => {
    const broken = defaultRmcpConfig();
    broken.settings.retentionYears = 3;
    expect(validateRmcpConfig(broken).join(' ')).toMatch(/at least 5 years/);
  });

  it('refuses thresholds that overlap, and questions with one answer', () => {
    const broken = defaultRmcpConfig();
    broken.frameworks.staff.mediumFrom = 70;
    broken.frameworks.staff.highFrom = 60;
    broken.frameworks.staff.factors[0].questions[0].answers.length = 1;
    const problems = validateRmcpConfig(broken).join(' ');
    expect(problems).toMatch(/Medium must start/);
    expect(problems).toMatch(/at least two answers/);
  });
});

describe('dates and versions', () => {
  it('adds months and clamps to the end of a shorter month', () => {
    expect(addMonths('2026-11-29', 12)).toBe('2027-11-29');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('nonsense', 3)).toBe('');
  });

  it('bumps the minor version', () => {
    expect(nextMinorVersion('3.2')).toBe('3.3');
    expect(nextMinorVersion('1.0')).toBe('1.1');
  });
});
