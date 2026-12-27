/**
 * Home's plan: a verdict only where the practice published a needs analysis.
 */
import { describe, it, expect } from 'vitest';
import { deriveHomeFacts } from '../homeFacts';
import { deriveHomePlan, planSummary, type HomePlanFacts } from '../homePlan';

const facts = (over: Partial<HomePlanFacts> = {}): HomePlanFacts => ({
  fnaStatuses: [],
  gapAnalysis: [],
  policyCounts: { risk: 2, medical: 1, retirement: 2, investment: 2, estate: 0 },
  premiums: { risk: 2150, medical: 5430, retirement: 1500, investment: 400, estate: 0 },
  totalLifeCover: 4_200_000,
  lifeCoverNeeded: 6_000_000,
  medicalPlanName: 'Classic Saver',
  dependantCount: 2,
  retirementSaved: 1_670_000,
  investmentValue: 640_000,
  investmentGoals: ['on-track'],
  retirementResults: {
    projectedCapital: 8_400_000,
    requiredCapital: 11_200_000,
    requiredAdditionalContribution: 1850,
  },
  ...over,
});

const published = (key: string, publishedAt = '2026-09-03T10:00:00.000Z') => ({
  key,
  status: 'published',
  publishedAt,
});

describe('deriveHomePlan', () => {
  it('draws a bar only where both what is held and what is needed are known', () => {
    const none = deriveHomePlan(facts());
    expect(none.areas.map((a) => a.progress)).toEqual(Array(5).fill(undefined));

    const reviewed = deriveHomePlan(
      facts({ fnaStatuses: ['risk', 'medical', 'retirement'].map((k) => published(k)) }),
    );
    const byId = Object.fromEntries(reviewed.areas.map((a) => [a.id, a.progress]));
    expect(byId.risk).toBe(70); // R4.2m of R6m
    expect(byId.retirement).toBe(75); // R8.4m of R11.2m
    expect(byId.medical).toBeUndefined(); // no figure to measure it by

    const over = deriveHomePlan(
      facts({ fnaStatuses: [published('risk')], totalLifeCover: 9_000_000 }),
    );
    expect(over.areas[0].progress).toBe(100);
  });

  it('with nothing published, shows what is held and no verdict anywhere', () => {
    const plan = deriveHomePlan(
      facts({
        // A gap the overview might list must not turn into a verdict unreviewed.
        gapAnalysis: [{ label: 'Life Cover', status: 'gap' }],
        fnaStatuses: [{ key: 'risk', status: 'draft' }],
      }),
    );
    expect(plan.state).toBe('none');
    expect(plan.reviewedCount).toBe(0);
    expect(plan.areas.map((a) => a.status)).toEqual(Array(5).fill('not-reviewed'));
    const risk = plan.areas[0];
    expect(risk.headline).toBe('Life cover R4,200,000');
    expect(risk.against).toBeUndefined();
    expect(risk.note).toMatch(/Not yet measured/);
    // Retirement shows the savings, not a projection nobody has made.
    expect(plan.areas[2].headline).toBe('R1,670,000 saved across 2 funds');
    expect(plan.retirement).toMatchObject({ reviewed: false, saved: 1_670_000 });
    expect(plan.retirement.projected).toBeUndefined();
  });

  it('with some published, measures those and leaves the rest as facts', () => {
    const plan = deriveHomePlan(
      facts({
        fnaStatuses: [published('risk'), published('retirement', '2026-10-01T00:00:00.000Z')],
        gapAnalysis: [
          { label: 'Life Cover', status: 'gap' },
          { label: 'Disability Cover', status: 'good' },
          { label: 'Retirement Savings', status: 'caution' },
        ],
      }),
    );
    expect(plan.state).toBe('partial');
    expect(plan.reviewedCount).toBe(2);
    expect(plan.lastReviewedAt).toBe('2026-10-01T00:00:00.000Z');
    expect(plan.areas.map((a) => [a.id, a.status])).toEqual([
      ['risk', 'shortfall'],
      ['medical', 'not-reviewed'],
      ['retirement', 'review'],
      ['investment', 'not-reviewed'],
      ['estate', 'not-reviewed'],
    ]);
    expect(plan.areas[0].against).toBe('of R6,000,000 needed');
    expect(plan.areas[2]).toMatchObject({
      headline: 'On course for R8,400,000',
      against: 'of R11,200,000 needed',
    });
    expect(plan.retirement).toMatchObject({
      reviewed: true,
      projected: 8_400_000,
      required: 11_200_000,
      extraMonthly: 1850,
    });
  });

  it('with all five published, is full and on track where nothing is short', () => {
    const plan = deriveHomePlan(
      facts({
        fnaStatuses: ['risk', 'medical', 'retirement', 'investment', 'estate'].map((k) =>
          published(k),
        ),
      }),
    );
    expect(plan.state).toBe('full');
    expect(plan.areas.every((a) => a.status === 'on-track')).toBe(true);
  });

  // Codex review on #795: Investments said "On track" whatever the goals said.
  it('takes the investment verdict from the published goals, never from their absence', () => {
    const investment = (goals: HomePlanFacts['investmentGoals']) =>
      deriveHomePlan(
        facts({ fnaStatuses: [published('investment')], investmentGoals: goals }),
      ).areas.find((a) => a.id === 'investment')!;

    expect(investment(['on-track', 'shortfall', 'review']).status).toBe('shortfall');
    expect(investment(['on-track', 'shortfall', 'review']).note).toBe('1 of 3 goals on track');
    expect(investment(['on-track', 'review']).status).toBe('review');
    expect(investment(['on-track']).status).toBe('on-track');
    expect(investment([]).status).toBe('review');
    expect(investment([]).note).toBe('No goal measured yet');
  });

  it('names a medical plan with the people on it', () => {
    expect(deriveHomePlan(facts()).areas[1].headline).toBe('Classic Saver, you and 2 dependants');
    expect(deriveHomePlan(facts({ dependantCount: 0 })).areas[1].headline).toBe(
      'Classic Saver, you',
    );
    expect(
      deriveHomePlan(facts({ policyCounts: { ...facts().policyCounts, medical: 0 } })).areas[1]
        .headline,
    ).toBe('No medical aid on record');
  });
});

describe('planSummary', () => {
  it('says how far the review has got, by the adviser’s name', () => {
    const none = deriveHomePlan(facts());
    expect(planSummary(none, 'Shawn')).toMatch(/^Shawn has not reviewed your plan yet/);
    const partial = deriveHomePlan(facts({ fnaStatuses: [published('risk')] }));
    expect(planSummary(partial, 'Shawn')).toBe('Shawn has reviewed 1 of your five plan areas.');
    expect(planSummary(partial, undefined)).toBe(
      'Your adviser has reviewed 1 of your five plan areas.',
    );
  });
});

describe('deriveHomeFacts: investment goals', () => {
  const view = (status: string, goalResults: unknown[]) => ({
    fnaStatuses: [{ key: 'investment', status }],
    gapAnalysis: [],
    fnaResultsMap: { investment: { results: { goalResults } } },
    policiesByCategory: {},
    pillars: [],
    retirementCurrentValue: 0,
    investmentCurrentValue: 0,
  });

  it('reads each goal of a published analysis, and nothing from a draft', () => {
    const goals = [
      { goalStatus: 'overfunded' },
      { goalStatus: 'moderate-shortfall' },
      { goalStatus: 'significant-shortfall' },
      { goalStatus: 'something-new' },
    ];
    expect(deriveHomeFacts(view('published', goals)).investmentGoals).toEqual([
      'on-track',
      'review',
      'shortfall',
      'review',
    ]);
    expect(deriveHomeFacts(view('draft', goals)).investmentGoals).toEqual([]);
  });
});

describe('who the medical aid covers', () => {
  const headline = (data: Record<string, unknown>) => {
    const overview = {
      fnaStatuses: [],
      gapAnalysis: [],
      fnaResultsMap: {},
      policiesByCategory: {
        medical: [
          {
            id: 'm1',
            providerName: 'Example Scheme',
            categoryId: 'medical_aid',
            data,
            updatedAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
      pillars: [
        { id: 'medical-aid', policyCount: 1, monthlyPremium: 4_200, primaryValue: 'Example Plan' },
      ],
      retirementCurrentValue: 0,
      investmentCurrentValue: 0,
      // Two children who depend on the client, whoever is on the scheme.
      profile: {
        familyMembers: [{ isFinanciallyDependent: true }, { isFinanciallyDependent: true }],
      },
    };
    const { areas } = deriveHomePlan(deriveHomeFacts(overview));
    return areas.find((a) => a.id === 'medical')?.headline;
  };

  it('counts the people on the scheme, not everyone who depends on the client', () => {
    expect(headline({ medical_aid_dependents: 0 })).toBe('Example Plan, you');
    expect(headline({ medical_aid_dependents: '1' })).toBe('Example Plan, you and 1 dependant');
  });

  it('names nobody where the policy does not say who is covered', () => {
    expect(headline({})).toBe('Example Plan');
    expect(headline({ medical_aid_dependents: '' })).toBe('Example Plan');
  });
});
