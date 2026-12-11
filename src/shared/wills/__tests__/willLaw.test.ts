/** The legal table against the facts it copies. */
import { describe, expect, it } from 'vitest';
import { COMPANY } from '../../../config/companyFacts';
import { WillAnswersSchema } from '../answers';
import { PRIMARY_EXECUTOR, WILL_LAW } from '../willLaw';
import { simpleWill } from './fixtures';

describe('the will law table', () => {
  it('names the firm exactly as the company record does', () => {
    expect(PRIMARY_EXECUTOR).toEqual({
      legalName: COMPANY.legalName,
      registrationNumber: COMPANY.registrationNumber,
      tradingName: COMPANY.tradingName,
    });
  });

  it('fixes the executor fee the owner chose: 3.5% of assets and 6% of income', () => {
    expect(WILL_LAW.executorFee).toEqual({ assetsRate: 0.035, incomeRate: 0.06 });
  });
});

describe('the answers schema', () => {
  it('accepts a complete set of answers', () => {
    expect(WillAnswersSchema.safeParse(simpleWill()).success).toBe(true);
  });

  it('holds a minor’s inheritance only until an age the table allows', () => {
    const minors = { method: 'testamentary_trust' as const, trusteePersonIds: ['sister'] };
    for (const vestingAge of WILL_LAW.vestingAges) {
      const parsed = WillAnswersSchema.safeParse(simpleWill({ minors: { ...minors, vestingAge } }));
      expect(parsed.success, `vesting at ${vestingAge}`).toBe(true);
    }
    const odd = WillAnswersSchema.safeParse(simpleWill({ minors: { ...minors, vestingAge: 19 } }));
    expect(odd.success).toBe(false);
  });

  it('refuses a share of nothing and a version it does not know', () => {
    const zeroShare = simpleWill();
    zeroShare.residue.heirs[0].sharePercent = 0;
    expect(WillAnswersSchema.safeParse(zeroShare).success).toBe(false);
    expect(WillAnswersSchema.safeParse({ ...simpleWill(), schemaVersion: 2 }).success).toBe(false);
  });
});
