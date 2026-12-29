/**
 * Cover taken out after a risk analysis was published counts against its
 * needs. Without it a client who had just placed the recommended cover read
 * "Life cover R 2 000 000 across 1 policy" and below it "None in place".
 */
import { describe, expect, it } from 'vitest';
import { withCoverSince } from '../clientOverview/coverSince';
import type { Policy } from '../clientOverview/policyFields';

const PUBLISHED = '2026-09-03T10:00:00.000Z';
const BEFORE = '2026-09-01T08:00:00.000Z';
const AFTER = '2026-09-20T08:00:00.000Z';

const policy = (data: Record<string, unknown>, createdAt?: string): Policy => ({
  id: `${createdAt}-${JSON.stringify(data)}`,
  providerName: 'Insurer',
  categoryId: 'risk_planning',
  data,
  createdAt,
  updatedAt: AFTER,
});

const life = (over: Record<string, unknown> = {}) => ({
  riskType: 'life',
  label: 'Life Cover',
  grossNeed: 6_000_000,
  existingCoverPersonal: 0,
  existingCoverGroup: 0,
  existingCoverTotal: 0,
  netShortfall: 6_000_000,
  finalRecommendedCover: 6_000_000,
  ...over,
});

const after = (need: Record<string, unknown>, policies: Policy[], publishedAt = PUBLISHED) =>
  (
    withCoverSince({ publishedAt, finalNeeds: [need] }, policies)?.finalNeeds as Array<
      Record<string, unknown>
    >
  )[0];

describe('cover recorded after the analysis', () => {
  it('counts against the need, which stays as published', () => {
    expect(after(life(), [policy({ risk_life_cover: 2_000_000 }, AFTER)])).toEqual({
      ...life(),
      coverSince: 2_000_000,
      existingCoverPersonal: 2_000_000,
      existingCoverTotal: 2_000_000,
      netShortfall: 4_000_000,
      finalRecommendedCover: 4_000_000,
    });
  });

  it('is measured by the benefit each need is about', () => {
    const placed = policy(
      {
        risk_disability: 1_000_000,
        risk_severe_illness: 500_000,
        risk_temporary_icb: 30_000,
        risk_permanent_icb: 20_000,
      },
      AFTER,
    );
    const since = (riskType: string) => after(life({ riskType }), [placed]).coverSince;
    expect(since('disability')).toBe(1_000_000);
    expect(since('severeIllness')).toBe(500_000);
    expect(since('incomeProtectionTemporary')).toBe(30_000);
    expect(since('incomeProtectionPermanent')).toBe(20_000);
    expect(since('life')).toBeUndefined();
    expect(since('somethingElse')).toBeUndefined();
  });

  it('leaves an analysis alone when nothing was recorded since', () => {
    const analysis = { publishedAt: PUBLISHED, finalNeeds: [life()] };
    expect(withCoverSince(analysis, [policy({ risk_life_cover: 2_000_000 }, BEFORE)])).toBe(
      analysis,
    );
    // A record that does not say when it was made is not taken for a new one.
    expect(withCoverSince(analysis, [policy({ risk_life_cover: 2_000_000 })])).toBe(analysis);
    expect(withCoverSince(null, [policy({ risk_life_cover: 1 }, AFTER)])).toBeNull();
    const undated = { finalNeeds: [life()] };
    expect(withCoverSince(undated, [policy({ risk_life_cover: 1 }, AFTER)])).toBe(undated);
  });

  it('does not count cover twice that the adviser typed in first and recorded later', () => {
    const typed = life({
      existingCoverPersonal: 2_000_000,
      existingCoverTotal: 2_000_000,
      netShortfall: 4_000_000,
      finalRecommendedCover: 4_000_000,
    });
    const recorded = policy({ risk_life_cover: 2_000_000 }, AFTER);
    expect(after(typed, [recorded])).toEqual(typed);
    // With another million on top, only that million is new.
    expect(after(typed, [recorded, policy({ risk_life_cover: 1_000_000 }, AFTER)])).toMatchObject({
      coverSince: 1_000_000,
      existingCoverTotal: 3_000_000,
      netShortfall: 3_000_000,
    });
  });

  it('counts only the new policy where the adviser left an older one out', () => {
    const policies = [
      policy({ risk_life_cover: 1_000_000 }, BEFORE),
      policy({ risk_life_cover: 2_000_000 }, AFTER),
    ];
    expect(after(life(), policies).coverSince).toBe(2_000_000);
  });

  it('keeps cover through an employer as the analysis has it, and business cover out', () => {
    const need = life({
      existingCoverPersonal: undefined,
      existingCoverGroup: 1_500_000,
      existingCoverTotal: 1_500_000,
      netShortfall: 4_500_000,
    });
    const placed = policy({ risk_life_cover: 2_000_000 }, AFTER);
    const keyPerson = policy(
      { risk_life_cover: 5_000_000, risk_policy_purpose: 'key_person' },
      AFTER,
    );
    expect(after(need, [placed, keyPerson])).toMatchObject({
      coverSince: 2_000_000,
      existingCoverPersonal: 2_000_000,
      existingCoverGroup: 1_500_000,
      existingCoverTotal: 3_500_000,
      netShortfall: 2_500_000,
    });
  });

  it('takes it off what the adviser recommends too, whether or not that is the calculated gap', () => {
    const million = [policy({ risk_life_cover: 1_000_000 }, AFTER)];
    expect(after(life({ finalRecommendedCover: 1_500_000 }), million)).toMatchObject({
      netShortfall: 5_000_000,
      finalRecommendedCover: 500_000,
    });
    expect(after(life({ finalRecommendedCover: undefined }), million)).toMatchObject({
      netShortfall: 5_000_000,
      finalRecommendedCover: 5_000_000,
    });
  });
});
