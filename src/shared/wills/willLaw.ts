/**
 * The figures and fixed parties the will builder relies on, in one place.
 *
 * A will outlives the code that drafted it, so nothing here is repeated in a
 * rule, a clause or a screen: they read it from this table. When the law or
 * the firm's terms change, change the figure here and `checkedOn`, then run
 * the suite.
 *
 * Where each figure comes from is beside it. "Primary" means it was read from
 * the statute, a Government Notice or the regulator's own page on `checkedOn`;
 * "secondary" means it rests on published commentary because the primary text
 * could not be reached from the build environment, and it is to be confirmed
 * by the attorney who reviews the clause library.
 *
 * Estate duty and capital gains figures are not here. They belong to the
 * tax-year table (`shared/tax/taxYear.ts`) and the estate calculators
 * (`shared/calculators/estate/estateMaths.ts`), which the will builder reads
 * when it estimates what an estate will cost to wind up.
 *
 * Pure data: no imports, no clock.
 */

export const WILL_LAW = {
  checkedOn: '11 December 2026',

  /** Wills Act 7 of 1953 s4: a person of 16 or older may make a will. Secondary. */
  testatorMinimumAge: 16,
  /** Wills Act s1, "competent witness": 14 or older and able to testify. Secondary. */
  witnessMinimumAge: 14,
  /** Children's Act 38 of 2005 s17: a child becomes a major at 18. Secondary. */
  majorityAge: 18,
  /** The ages a testamentary trust may hold a minor's inheritance until. */
  vestingAges: [18, 21, 25],

  /**
   * How long an heir must outlive the testator to inherit. Not a statutory
   * figure: it is the firm's drafting standard, so that a couple who die in
   * the same accident do not have one estate pass through the other.
   */
  survivorshipDays: 30,

  /**
   * The executor's remuneration the will fixes (owner's decision, 11 December
   * 2026). It mirrors the tariff prescribed under the Administration of
   * Estates Act 66 of 1965 s51(1)(b): 3.5% of the gross value of the assets
   * and 6% of the income collected after death. Secondary for the tariff; the
   * will states the figures itself, so it does not depend on the tariff.
   * Value-added tax is added where the executor is a vendor; the clause says
   * "where applicable" and names no rate.
   */
  executorFee: { assetsRate: 0.035, incomeRate: 0.06 },
} as const;

/**
 * The executor every will from this builder nominates first.
 *
 * Copied from `src/config/companyFacts.ts`, which imports an icon library and
 * so cannot be loaded by the Edge Function. `willLaw.test.ts` fails if the two
 * drift apart.
 */
export const PRIMARY_EXECUTOR = {
  legalName: 'Wealthfront (Pty) Ltd',
  registrationNumber: '2024/071953/07',
  tradingName: 'Navigate Wealth',
} as const;
