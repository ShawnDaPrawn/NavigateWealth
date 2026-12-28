/**
 * What the client is sent of their own needs analysis: the results and what they
 * were worked out from, never why the adviser changed a figure, and nothing of a
 * draft but that there is one.
 */
import { describe, expect, it, vi } from 'vitest';
import { draftAnalysisFor, publishedAnalysisFor } from '../needs-analysis-client-view.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../fna-intake-adviser-resolver.ts', () => ({ resolveClientAdviserUserId: vi.fn() }));

const client = { id: 'client-1', role: 'client' };
const adviser = { id: 'adviser-1', role: 'adviser' };
const published = { id: 'a-1', clientId: 'client-1', status: 'published', version: 2 };
const shown = (analysis: object) => publishedAnalysisFor(client, { ...published, ...analysis });

describe('a published analysis, for the client', () => {
  it('leaves out why a risk figure was changed and by whom, and keeps the figure', () => {
    const why = {
      reason: 'Client is hard to reach',
      classification: 'Client Preference',
      overriddenBy: 'adviser-1',
      overriddenAt: '2026-05-01',
    };
    expect(
      shown({
        adjustments: { life: { originalValue: 1, overrideValue: 2, ...why } },
        finalNeeds: [
          {
            label: 'Life',
            riskNotes: ['Reviewed yearly'],
            advisorOverride: { overrideValue: 2, ...why },
          },
        ],
      }),
    ).toEqual({
      ...published,
      adjustments: { life: { originalValue: 1, overrideValue: 2 } },
      finalNeeds: [
        { label: 'Life', riskNotes: ['Reviewed yearly'], advisorOverride: { overrideValue: 2 } },
      ],
    });
  });

  it("keeps the medical figures the portal shows, without the adviser's justification", () => {
    expect(
      shown({
        adjustments: { hospitalCoverOverride: 'comprehensive', msaOverride: true, notes: 'x' },
      }),
    ).toEqual({
      ...published,
      adjustments: { hospitalCoverOverride: 'comprehensive', msaOverride: true },
    });
    expect(shown({ adjustments: { retirementAge: 60, adviserNotes: 'x' } })).toEqual({
      ...published,
      adjustments: { retirementAge: 60 },
    });
  });

  it('keeps the notes written for the client, and leaves out those written for the adviser', () => {
    expect(
      shown({
        adviserNotes: 'Top up before the end of February.',
        adjustments: [{ field: 'raContributions', newValue: 5, reason: 'x' }],
        recommendations: [{ title: 'Use the allowance', adviserComment: 'x' }],
        results: { assumptions: ['Rates of 2026/27'], advisoryNotes: ['x'] },
        inputs: {
          planningNotes: 'Two children',
          adviserNotes: 'x',
          adviserAdjustments: { reason: 'x' },
        },
      }),
    ).toEqual({
      ...published,
      adviserNotes: 'Top up before the end of February.',
      adjustments: [{ field: 'raContributions', newValue: 5 }],
      recommendations: [{ title: 'Use the allowance' }],
      results: { assumptions: ['Rates of 2026/27'] },
      inputs: { planningNotes: 'Two children', adviserAdjustments: {} },
    });
  });

  it('leaves out the recommendations the adviser decided against', () => {
    const recommendations = [
      { title: 'Use the allowance', status: 'accepted' },
      { title: 'Sell the flat', status: 'rejected' },
      { title: 'From before there was a choice' },
      null,
    ];
    expect(shown({ recommendations })).toEqual({
      ...published,
      recommendations: [recommendations[0], recommendations[2], null],
    });
    const stored = { ...published, recommendations };
    expect(publishedAnalysisFor(adviser, stored)).toBe(stored);
  });

  it('is nothing at all while it is not published', () => {
    expect(shown({ status: 'draft', results: { shortfall: 1 } })).toBeNull();
    expect(shown({ status: 'archived' })).toBeNull();
    expect(shown({ status: undefined })).toBeNull();
    expect(publishedAnalysisFor(client, undefined)).toBeNull();
  });
});

describe('a draft', () => {
  const draft = { ...published, status: 'draft', createdAt: '2026-01-01', updatedAt: '2026-01-02' };

  it('tells the client that there is one, and since when', () => {
    expect(draftAnalysisFor(client, draft)).toEqual({
      createdAt: '2026-01-01',
      updatedAt: '2026-01-02',
    });
    expect(draftAnalysisFor(client, null)).toBeNull();
  });
});

describe('the practice', () => {
  it('gets an analysis as it is stored', () => {
    const analysis = { ...published, status: 'draft', adjustments: { notes: 'x' } };
    for (const caller of [adviser, { id: 'admin-1', role: 'super_admin' }]) {
      expect(publishedAnalysisFor(caller, analysis)).toBe(analysis);
      expect(draftAnalysisFor(caller, analysis)).toBe(analysis);
      expect(publishedAnalysisFor(caller, undefined)).toBeNull();
      expect(draftAnalysisFor(caller, undefined)).toBeNull();
    }
  });
});
