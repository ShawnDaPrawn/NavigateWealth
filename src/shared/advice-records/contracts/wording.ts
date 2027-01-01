/**
 * Wording that more than one contract uses. It is written for the client, in
 * the words of GUIDELINES §23: say what is so, and never more than is so.
 *
 * Amounts that change with the Budget come from `taxYear.ts`, so a contract
 * never holds an old limit.
 */
import { formatRand as rand } from '../../formatting/format.ts';
import { TAX_YEAR } from '../../tax/taxYear.ts';

const percent = (share: number) => `${Number((share * 100).toFixed(1))}%`;

export const LIMITS = {
  taxYear: TAX_YEAR.label,
  tfsaYear: rand(TAX_YEAR.taxFreeSavings.annualLimit),
  tfsaLife: rand(TAX_YEAR.taxFreeSavings.lifetimeLimit),
  tfsaPenalty: percent(TAX_YEAR.taxFreeSavings.excessPenaltyRate),
  raShare: percent(TAX_YEAR.retirementFundDeduction.rate),
  raCap: rand(TAX_YEAR.retirementFundDeduction.annualCap),
  smallFund: rand(TAX_YEAR.retirementLumpSums.deMinimis),
  lumpSumFree: rand(TAX_YEAR.retirementLumpSums.retirementTable[1].threshold),
  withdrawalFree: rand(TAX_YEAR.retirementLumpSums.withdrawalTable[1].threshold),
  drawdownMin: percent(TAX_YEAR.livingAnnuity.minDrawdown),
  drawdownMax: percent(TAX_YEAR.livingAnnuity.maxDrawdown),
  savingsPotMin: rand(TAX_YEAR.twoPot.minWithdrawal),
} as const;

/** Rules most contracts share, as staff see them. */
export const CODE_ADVICE =
  'FAIS General Code of Conduct, s8 (suitable advice) and s9 (record of advice)';
export const CODE_COSTS = 'FAIS General Code of Conduct, s7 (fees, charges, risks and penalties)';
export const CODE_REPLACE =
  'FAIS General Code of Conduct, s8(1)(d), s8(1)(e) and s9(1)(d) (replacing a product)';
export const PPR_LIFE = 'Policyholder Protection Rules (Long-term Insurance), 2017';

export const TELL_THE_INSURER =
  'Answer every question in the application fully and honestly, and tell the insurer about any change in your health, work, habits or hobbies before the cover starts. If something important is left out, the insurer may reduce or refuse a claim or cancel the policy.';

export const UNDERWRITING =
  'The insurer decides whether to accept you and on what terms. It may ask for medical tests, raise the premium, exclude certain claims, or decline the cover. The quoted premium is not final until the insurer has accepted you in writing.';

export const COVER_LAPSES =
  'The cover lasts only while the premiums are paid. If premiums stop, the cover ends after the days of grace in the policy, and there is normally no money back.';

export const COOLING_OFF_LIFE =
  'You may cancel a new life insurance policy within 31 days of receiving the policy documents, as long as no claim has been made. The insurer may keep the cost of the cover you had in that time.';

export const PREMIUM_RISES =
  'Premiums may rise every year, and may also rise when a guarantee period ends. Ask to see what the premium is expected to be in 10 and 20 years, not only what it is today.';

export const KEEP_OLD_COVER =
  'Do not cancel your existing cover until the new insurer has accepted you in writing and the new cover has started. If you cancel first, you could be left with no cover, or be unable to get the same cover again.';

export const MARKET_RISK =
  'The value of an investment can go down as well as up, and you may get back less than you put in. Past performance does not tell you what will happen in future.';

export const ESTIMATES =
  'Projections and illustrations use assumptions about growth, inflation and costs. They are examples, not promises.';

export const INVESTMENT_COSTS =
  'Costs reduce what you earn. The effective annual cost (EAC) shows all the costs of an investment as one yearly percentage, so that you can compare it with others. Ask for the EAC of each option before you sign.';

export const NO_TAX_ADVICE =
  'What this record says about tax is general and is based on the law as it stands today. It is not a tax opinion. Speak to your tax practitioner about your own return.';

export const RETIREMENT_LOCK =
  'Retirement savings are meant for retirement. Except for the savings part of your fund, you can generally not get to the money before you are 55.';

export const REPLACEMENT =
  'Replacing a product has costs and consequences. You may pay fees twice, lose benefits or guarantees you have now, start new waiting periods or exclusions, or pay tax. The comparison in this record shows what we know about both products. Please read it before you decide.';
