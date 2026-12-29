/** The one score at the head of a client's overview, on the staff's page, the client's home and in the PDF. */
import { describe, expect, it } from 'vitest';
import {
  HEALTH_INDICATORS,
  type HealthScoreInputs,
  deriveHealthScore,
  healthReading,
} from '../clientOverview/healthScore';

describe('deriveHealthScore', () => {
  const baseInputs: HealthScoreInputs = {
    indicators: [{ id: 'dti', status: 'good' }],
    gapAnalysis: [],
    fnaStatuses: [],
    grossMonthly: 0,
    profile: null,
    retirementFnaPublished: false,
    retirementFnaResult: null,
    netWorth: -100,
  };

  it('returns 0 when nothing is in place (only profile + net-worth buckets active, all empty)', () => {
    expect(deriveHealthScore({ ...baseInputs })).toBe(0);
  });

  it('gives no score while none of the indicators under it has a figure', () => {
    // What a new client has: a tax number, and a net worth of nothing at all.
    const newClient: HealthScoreInputs = {
      ...baseInputs,
      profile: { taxNumber: '123' },
      netWorth: 0,
    };
    expect(deriveHealthScore(newClient)).toBe(30);
    const indicators = HEALTH_INDICATORS.map(({ id }) => ({ id, status: 'no-data' as const }));
    expect(deriveHealthScore({ ...newClient, indicators })).toBeNull();
    // The net worth has a place of its own beside the score, not under it.
    expect(
      deriveHealthScore({
        ...newClient,
        indicators: [...indicators, { id: 'net_worth', status: 'good' }],
      }),
    ).toBeNull();
  });

  it('returns 100 when every scoring bucket is fully satisfied', () => {
    expect(
      deriveHealthScore({
        ...baseInputs,
        gapAnalysis: [
          { label: 'Life', status: 'good', current: '', recommended: '' },
          { label: 'Disability', status: 'good', current: '', recommended: '' },
        ],
        fnaStatuses: [
          { status: 'published', loading: false },
          { status: 'published', loading: false },
        ],
        grossMonthly: 50000,
        profile: {
          taxNumber: '123',
          emergencyContactName: 'Jane',
          familyMembers: [{}],
          assets: [{}],
          liabilities: [],
        },
        retirementFnaPublished: true,
        retirementFnaResult: { results: { hasShortfall: false } },
        netWorth: 1_000_000,
      }),
    ).toBe(100);
  });

  it('awards the minor-shortfall retirement tier (10 of 15)', () => {
    // Active buckets: profile (20 -> 0), savings (15 -> 10), net worth (10 -> 0).
    // round(10 / 45 * 100) = 22.
    expect(
      deriveHealthScore({
        ...baseInputs,
        retirementFnaPublished: true,
        retirementFnaResult: {
          results: { hasShortfall: true, capitalShortfall: 10, requiredCapital: 100 },
        },
        netWorth: -1,
      }),
    ).toBe(22);
  });

  it('gives half credit for caution gaps and a break-even net worth', () => {
    // coverage 30 -> 15 (caution); profile 20 -> 0; net worth 10 -> 5 (break-even).
    // round((15 + 5) / 60 * 100) = 33.
    expect(
      deriveHealthScore({
        ...baseInputs,
        gapAnalysis: [{ label: 'Life', status: 'caution', current: '', recommended: '' }],
        netWorth: 0,
      }),
    ).toBe(33);
  });
});

describe('healthReading', () => {
  it.each([
    [100, 'Strong', 'ok'],
    [75, 'Strong', 'ok'],
    [74, 'Fair', 'warn'],
    [50, 'Fair', 'warn'],
    [49, 'Needs Work', 'bad'],
    [25, 'Needs Work', 'bad'],
    [24, 'Getting Started', 'bad'],
    [0, 'Getting Started', 'bad'],
  ])('reads %i as "%s"', (score, label, tone) => {
    expect(healthReading(score)).toEqual({ value: String(score), label, tone });
  });

  it('has a word but neither a number nor a colour for a score that is not there', () => {
    expect(healthReading(null)).toEqual({ value: '—', label: 'Not enough on file yet' });
  });
});
