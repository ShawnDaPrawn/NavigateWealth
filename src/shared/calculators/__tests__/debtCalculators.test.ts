/**
 * The debt and cash flow calculators, checked against figures worked out by
 * hand. A loan at 12% a year is 1% a month, and 1.01^12 = 1.12682503.
 */
import { describe, expect, it } from 'vitest';
import { TAX_YEAR } from '../../tax/taxYear';
import { transferDutyOn, transferDutyThreshold } from '../../tax/transferDuty';
import { bondAffordabilityCalculator as affordability } from '../debt/bondAffordability';
import { bondOrInvestCalculator as bondOrInvest, compareBondOrInvest } from '../debt/bondOrInvest';
import { budgetCalculator as budget } from '../debt/budget';
import { debtPayoffCalculator as payoff, payOffDebts } from '../debt/debtPayoff';
import { emergencyFundCalculator as emergency, monthsToReach } from '../debt/emergencyFund';
import { compareRentOrBuy, rentOrBuyCalculator as rentOrBuy } from '../debt/rentOrBuy';
import { instalmentWithBalloon, vehicleFinanceCalculator as vehicle } from '../debt/vehicleFinance';
import { loanBalanceAfter, loanFromInstalment, loanInstalment, runOffLoan } from '../maths';
import type { CalculatorResult } from '../types';

const GROWTH = Math.pow(1.01, 12);

const figure = (result: CalculatorResult, label: string) => {
  const found = result.figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found.value;
};

describe('transfer duty', () => {
  it('charges nothing up to the threshold and the scale above it', () => {
    expect(transferDutyThreshold()).toBe(1_210_000);
    expect(transferDutyOn(0)).toBe(0);
    expect(transferDutyOn(1_210_000)).toBe(0);
    // 290,000 above the threshold at 3%.
    expect(transferDutyOn(1_500_000)).toBeCloseTo(8_700, 2);
    // 13,614 plus 6% of 336,200.
    expect(transferDutyOn(2_000_000)).toBeCloseTo(33_786, 2);
    // 53,544 plus 8% of 170,700.
    expect(transferDutyOn(2_500_000)).toBeCloseTo(67_200, 2);
    // 106,784 plus 11% of 5,200.
    expect(transferDutyOn(3_000_000)).toBeCloseTo(107_356, 2);
    // 1,241,456 plus 13% of 1,690,000.
    expect(transferDutyOn(15_000_000)).toBeCloseTo(1_461_156, 2);
  });

  it('keeps each band consistent with the one below it', () => {
    const bands = TAX_YEAR.transferDuty;
    for (let i = 1; i < bands.length; i++) {
      const below = bands[i - 1];
      const from = i > 1 ? (bands[i - 2].upTo ?? 0) : 0;
      expect(bands[i].base).toBeCloseTo(below.base + ((below.upTo ?? 0) - from) * below.rate, 2);
    }
  });
});

describe('loan sums', () => {
  it('turns an instalment back into the loan it repays', () => {
    const instalment = loanInstalment(1_500_000, 0.1075, 240);
    expect(loanFromInstalment(instalment, 0.1075, 240)).toBeCloseTo(1_500_000, 4);
    expect(loanFromInstalment(1000, 0, 24)).toBe(24_000);
    expect(loanBalanceAfter(1_500_000, 0.1075, instalment, 240)).toBeCloseTo(0, 2);
    expect(loanBalanceAfter(12_000, 0, 1000, 5)).toBe(7_000);
  });
});

describe('budget and net worth', () => {
  it('adds up the month and the balance sheet', () => {
    const result = budget.compute(budget.defaults);
    // 45,000 in; 14,000 + 4,000 + 8,000 + 5,000 + 6,000 + 4,500 + 3,000 = 44,500 out.
    expect(figure(result, 'Left over a month')).toBe(500);
    // 3,310,000 owned less 1,560,000 owed.
    expect(figure(result, 'Net worth')).toBe(1_750_000);
    expect(figure(result, 'Share of income saved')).toBeCloseTo(10, 6);
    expect(figure(result, 'Share of income repaying debt')).toBeCloseTo(13.3333, 3);
    expect(figure(result, 'Debt as a share of assets')).toBeCloseTo(47.1299, 3);
    // 60,000 of cash against 40,000 of spending without the saving: one full month, 1.5 in all.
    expect(figure(result, 'Cash covers spending for')).toBe(1);
    expect(result.figures.find((f) => f.label.startsWith('Cash covers'))?.meta).toContain(
      '1.5 months',
    );
    expect(result.tables[0].rows).toHaveLength(8);
    expect(result.tables[1].rows[9]).toEqual(['Net worth', 1_750_000]);
  });

  it('says when spending is more than income', () => {
    const result = budget.compute({ ...budget.defaults, housing: 20_000 });
    expect(figure(result, 'Left over a month')).toBe(-5_500);
    expect(result.headline).toContain('R5,500 more than the income');
    expect(result.figures[0].tone).toBe('bad');
  });

  it('shows a short budget with one sign, and says when there is no spending to cover', () => {
    const short = budget.compute({ ...budget.defaults, housing: 20_000 });
    const row = short.tables[0].rows.find((r) => r[0] === 'Left over');
    expect(row?.[1]).toBe(-5_500);
    const none = Object.fromEntries(
      Object.entries(budget.defaults).map(([key, value]) =>
        typeof value === 'number' && !['salary', 'otherIncome', 'cash'].includes(key)
          ? [key, 0]
          : [key, value],
      ),
    ) as typeof budget.defaults;
    const cover = budget.compute(none).figures.find((f) => f.label === 'Cash covers spending for');
    expect(cover?.meta).toBe('No spending entered to cover');
  });

  it('needs an income', () => {
    expect(budget.problem({ ...budget.defaults, salary: 0 })).toBe('Enter the income a month.');
    expect(budget.problem({ ...budget.defaults, cash: -1 })).toContain('zero or more');
  });
});

describe('emergency fund', () => {
  const plain = {
    monthlyExpenses: 10_000,
    monthsOfCover: 6,
    saved: 0,
    monthlySaving: 5000,
    interestRate: 0,
  };

  it('counts the months of saving to the target', () => {
    const result = emergency.compute(plain);
    expect(figure(result, 'Target')).toBe(60_000);
    expect(figure(result, 'Still short')).toBe(60_000);
    // 25,000 set aside is two full months of 10,000, 2.5 in all.
    const partly = emergency.compute({ ...plain, saved: 25_000 });
    expect(figure(partly, 'What is set aside covers')).toBe(2);
    expect(partly.figures.find((f) => f.label.startsWith('What is set aside'))?.meta).toContain(
      '2.5 months',
    );
    expect(figure(result, 'Time to reach it')).toBe(12);
    // Three months of cover is 30,000: six savings of 5,000.
    expect(result.tables[0].rows[0]).toEqual(['3 months', 30_000, 30_000, '6 months']);
  });

  it('lets interest shorten the wait', () => {
    // At 1% a month ten savings of 5,000 are 52,311 and eleven are 57,834, so 55,000 takes eleven.
    expect(monthsToReach(55_000, 0, 5000, 0.12)).toBe(11);
    expect(monthsToReach(55_000, 0, 5000, 0)).toBe(11);
    expect(monthsToReach(52_000, 0, 5000, 0.12)).toBe(10);
    expect(monthsToReach(52_000, 0, 5000, 0)).toBe(11);
  });

  it('does not blame a missing saving when one was entered', () => {
    const slow = emergency.compute({
      monthlyExpenses: 30_000,
      monthsOfCover: 6,
      saved: 0,
      monthlySaving: 100,
      interestRate: 0,
    });
    expect(slow.headline).toContain('R100 a month does not reach it within 100 years');
    expect(slow.headline).not.toContain('Without a monthly saving');
  });

  it('says when the target is met, and when it never will be', () => {
    expect(emergency.compute({ ...plain, saved: 60_000 }).headline).toContain('already covers');
    const stuck = emergency.compute({ ...plain, saved: 30_000, monthlySaving: 0 });
    expect(stuck.headline).toContain('it is not reached');
    expect(stuck.tables[0].rows.map((row) => row[3])).toEqual([
      'Reached',
      'Not reached',
      'Not reached',
      'Not reached',
    ]);
  });

  it('works the target and the words on the same whole months', () => {
    // 1.5 months was a target of R45,000 described as "2 months" of expenses.
    const result = emergency.compute({
      ...plain,
      monthlyExpenses: 30_000,
      monthsOfCover: 1.5,
      saved: 100_000,
    });
    expect(figure(result, 'Target')).toBe(60_000);
    expect(result.headline).toContain('covers 2 months of expenses, a target of R60,000');
  });
});

describe('vehicle finance', () => {
  const car = {
    price: 120_000,
    deposit: 0,
    interestRate: 12,
    termMonths: 12,
    balloonPercent: 0,
    initiationFee: 0,
    monthlyFee: 0,
  };

  it('works out the instalment with no balloon', () => {
    // 120,000 × 0.01 ÷ (1 − 1.01^−12).
    const expected = (120_000 * 0.01) / (1 - 1 / GROWTH);
    expect(expected).toBeCloseTo(10_661.85, 2);
    const result = vehicle.compute(car);
    expect(figure(result, 'Monthly instalment')).toBeCloseTo(expected, 6);
    expect(figure(result, 'Interest over the term')).toBeCloseTo(expected * 12 - 120_000, 6);
    expect(result.figures.some((f) => f.label.startsWith('Balloon'))).toBe(false);
  });

  it('leaves the balloon owing at the end and charges interest on it throughout', () => {
    // The instalment falls by 30,000 × 0.01 ÷ (1.01^12 − 1) = 2,365.46.
    const result = vehicle.compute({ ...car, balloonPercent: 25 });
    expect(figure(result, 'Monthly instalment')).toBeCloseTo(8_296.39, 2);
    expect(figure(result, 'Balloon owed at the end')).toBe(30_000);
    expect(figure(result, 'Saved each month by the balloon')).toBeCloseTo(2_365.46, 2);
    // 8,296.39 × 12 + 30,000 − 120,000.
    expect(figure(result, 'Interest over the term')).toBeCloseTo(9_556.7, 0);
    const rows = result.tables[0].rows;
    expect(rows[rows.length - 1][2]).toBeCloseTo(30_000, 4);
  });

  it('adds the fees: the initiation fee to the loan and the service fee to the month', () => {
    expect(instalmentWithBalloon(90_000, 0, 12, 30_000)).toBe(5_000);
    const result = vehicle.compute({
      ...car,
      interestRate: 0,
      deposit: 31_200,
      initiationFee: 1_200,
      monthlyFee: 50,
    });
    // 120,000 − 31,200 + 1,200 = 90,000 over 12 months, plus 50.
    expect(figure(result, 'Monthly instalment')).toBe(7_550);
    expect(figure(result, 'Fees over the term')).toBe(1_800);
    // 31,200 deposit + 90,000 of instalments + 600 of service fees.
    expect(figure(result, 'Total cost of the vehicle')).toBe(121_800);
  });

  it('rejects a balloon as large as the loan', () => {
    expect(vehicle.problem({ ...car, deposit: 80_000, balloonPercent: 40 })).toContain(
      'as large as the loan',
    );
    expect(vehicle.problem({ ...car, deposit: 120_000 })).toContain('smaller than the price');
  });
});

describe('bond affordability', () => {
  const buyer = {
    grossIncome: 100_000,
    netIncome: 70_000,
    livingExpenses: 30_000,
    otherDebt: 5000,
    deposit: 300_000,
    interestRate: 0,
    termYears: 20,
    repaymentShare: 30,
  };

  it('uses the share of income when it is the lower limit', () => {
    const result = affordability.compute(buyer);
    // 30% of 100,000 against 70,000 − 30,000 − 5,000 = 35,000.
    expect(figure(result, 'Instalment a month')).toBe(30_000);
    // With no interest, 240 instalments.
    expect(figure(result, 'Home loan')).toBe(7_200_000);
    expect(figure(result, 'Purchase price')).toBe(7_500_000);
    // 106,784 plus 11% of 4,505,200.
    expect(figure(result, 'Transfer duty')).toBeCloseTo(602_356, 2);
    expect(figure(result, 'Left each month')).toBe(5_000);
    expect(result.tables[1].rows[2][1]).toBeCloseTo(902_356, 2);
  });

  it('uses what is left after expenses when that is lower', () => {
    const result = affordability.compute({ ...buyer, livingExpenses: 45_000 });
    expect(figure(result, 'Instalment a month')).toBe(20_000);
    expect(result.figures.find((f) => f.label === 'Instalment a month')?.meta).toContain(
      'left after expenses',
    );
  });

  it('discounts the instalment at the loan rate, and tests a rise of two points', () => {
    const result = affordability.compute({ ...buyer, interestRate: 12, termYears: 1 });
    // 30,000 × (1 − 1.01^−12) ÷ 0.01.
    const loan = (30_000 * (1 - 1 / GROWTH)) / 0.01;
    expect(figure(result, 'Home loan')).toBeCloseTo(loan, 4);
    expect(figure(result, 'Instalment if rates rise')).toBeCloseTo(
      loanInstalment(loan, 0.14, 12),
      6,
    );
  });

  it('states the term the loan was worked over', () => {
    // 18 months, not "2 years".
    const notes = affordability.compute({ ...buyer, termYears: 1.5 }).notes.join(' ');
    expect(notes).toContain('repays over 1 year 6 months');
  });

  it('says when nothing is left for a loan', () => {
    const result = affordability.compute({ ...buyer, livingExpenses: 70_000 });
    expect(result.headline).toContain('supports no home loan');
    expect(figure(result, 'Home loan')).toBe(0);
    expect(affordability.problem({ ...buyer, netIncome: 120_000 })).toContain('cannot be more');
  });
});

describe('pay the bond or invest', () => {
  it('comes out even with no interest and no return', () => {
    const result = compareBondOrInvest({
      loanBalance: 120_000,
      interestRate: 0,
      yearsLeft: 10,
      extraMonthly: 1000,
      investmentReturn: 0,
    });
    // 1,000 instalment plus 1,000 extra clears it in 60 months; then 2,000 a month for 60 more.
    expect(result.instalment).toBe(1000);
    expect(result.clearedIn).toBe(60);
    expect(result.bondFirst).toBeCloseTo(120_000, 6);
    expect(result.investFirst).toBeCloseTo(120_000, 6);
  });

  it('comes out even when the investment earns exactly what the bond charges', () => {
    // 12% a year charged monthly is 12.682503% a year.
    const result = compareBondOrInvest({
      loanBalance: 1_000_000,
      interestRate: 12,
      yearsLeft: 15,
      extraMonthly: 2500,
      investmentReturn: (GROWTH - 1) * 100,
    });
    expect(result.bondFirst).toBeCloseTo(result.investFirst, 2);
    const faster = runOffLoan(1_000_000, 0.12, result.instalment + 2500);
    expect(result.clearedIn).toBe(faster.months);
    expect(result.interestSaved).toBeCloseTo(
      result.instalment * 180 - 1_000_000 - faster.totalInterest,
      2,
    );
  });

  it('favours whichever rate is higher', () => {
    const base = { ...bondOrInvest.defaults };
    const low = bondOrInvest.compute({ ...base, investmentReturn: 6 });
    expect(low.headline).toContain('paying the bond first leaves');
    expect(low.figures[0].tone).toBe('ok');
    const high = bondOrInvest.compute({ ...base, investmentReturn: 14 });
    expect(high.headline).toContain('investing first leaves');
    expect(high.figures[1].tone).toBe('ok');
    expect(high.tables[0].rows).toHaveLength(18);
  });

  it('needs an extra amount', () => {
    expect(bondOrInvest.problem({ ...bondOrInvest.defaults, extraMonthly: 0 })).toContain(
      'extra amount',
    );
  });
});

describe('debt payoff plan', () => {
  const two = [
    { name: 'Debt 1', balance: 1000, rate: 0, payment: 100 },
    { name: 'Debt 2', balance: 500, rate: 0, payment: 100 },
  ];

  it('rolls the extra and each freed minimum into the next debt', () => {
    // 300 a month. Debt 2 gets 200 a month and is clear in month 3; debt 1 then gets 300.
    const plan = payOffDebts(two, 100, 'snowball');
    expect(plan.months).toBe(5);
    expect(plan.debts.map((debt) => debt.clearedIn)).toEqual([5, 3]);
    expect(plan.interest).toBe(0);
  });

  it('keeps each debt on its own minimum when nothing moves across', () => {
    const plan = payOffDebts(two, 0, 'none');
    expect(plan.debts.map((debt) => debt.clearedIn)).toEqual([10, 5]);
    expect(plan.months).toBe(10);
  });

  it('matches a single loan run down at its payment', () => {
    const plan = payOffDebts(
      [{ name: 'Debt 1', balance: 10_000, rate: 0.12, payment: 1000 }],
      0,
      'avalanche',
    );
    const loan = runOffLoan(10_000, 0.12, 1000);
    expect(plan.months).toBe(loan.months);
    expect(plan.interest).toBeCloseTo(loan.totalInterest, 6);
  });

  it('pays the highest rate first for the least interest', () => {
    const debts = [
      { name: 'Debt 1', balance: 10_000, rate: 0.24, payment: 300 },
      { name: 'Debt 2', balance: 2000, rate: 0.1, payment: 100 },
    ];
    const avalanche = payOffDebts(debts, 500, 'avalanche');
    const snowball = payOffDebts(debts, 500, 'snowball');
    expect(avalanche.interest).toBeLessThan(snowball.interest);
    expect(snowball.debts[1].clearedIn ?? 0).toBeLessThan(avalanche.debts[1].clearedIn ?? 0);
    expect(payOffDebts(debts, 0, 'none').interest).toBeGreaterThan(snowball.interest);
  });

  it('reports the plan, the other order and the minimums', () => {
    const result = payoff.compute(payoff.defaults);
    // Minimums of 600 + 1,500 + 3,200 and 2,000 extra.
    expect(figure(result, 'Paid each month')).toBe(7_300);
    expect(result.headline).toContain('clears R177,000 of debt');
    // Debt 2 has the highest rate, so it goes first, though debt 1 is the smallest.
    expect(result.tables[0].rows[0][0]).toBe('Debt 2');
    expect(figure(result, 'Interest paid')).toBeLessThan(
      figure(result, 'Interest in the other order'),
    );
    expect(result.figures.find((f) => f.label === 'Interest in the other order')?.meta).toContain(
      'Smallest balance first',
    );
    const snowball = payoff.compute({ ...payoff.defaults, method: 'snowball' });
    expect(snowball.tables[0].rows[0][0]).toBe('Debt 1');
    expect(result.tables[0].rows).toHaveLength(3);
    expect(result.tables[1].rows.map((row) => row[0])).toEqual([
      'Minimums only',
      'Highest rate first',
      'Smallest balance first',
    ]);
    expect(figure(result, 'Interest saved')).toBeGreaterThan(0);
  });

  it('refuses a minimum that would take more than 100 years to clear a debt', () => {
    // R50 a month on R100,000 at 0% is 2,000 months; R100 at 1% about 2,150.
    for (const [rate1, payment1] of [
      [0, 50],
      [1, 100],
    ]) {
      expect(payoff.problem({ ...payoff.defaults, balance1: 100_000, rate1, payment1 })).toContain(
        'more than 100 years',
      );
    }
    expect(
      payoff.problem({ ...payoff.defaults, balance1: 100_000, rate1: 0, payment1: 84 }),
    ).toBeNull();
  });

  it('refuses a minimum that does not cover the interest', () => {
    expect(
      payoff.problem({ ...payoff.defaults, balance1: 100_000, rate1: 24, payment1: 1500 }),
    ).toContain('does not cover its interest of R2,000');
    expect(payoff.problem({ ...payoff.defaults, balance1: 0, balance2: 0, balance3: 0 })).toBe(
      'Enter at least one debt.',
    );
  });
});

describe('rent or buy', () => {
  const cash = {
    price: 1_200_000,
    deposit: 1_200_000,
    buyingCosts: 0,
    interestRate: 0,
    termYears: 10,
    ownershipCosts: 0,
    rent: 10_000,
    years: 1,
    propertyGrowth: 0,
    rentEscalation: 0,
    costEscalation: 0,
    investmentReturn: 0,
    sellingCosts: 0,
  };

  it('puts a cash buyer ahead by the rent not paid', () => {
    const [year] = compareRentOrBuy(cash).years;
    // The buyer keeps the home and invests the 10,000 a month the renter pays away.
    expect(year.buyer).toBe(1_320_000);
    // The renter keeps the 1,200,000 invested.
    expect(year.renter).toBe(1_200_000);
  });

  it('counts the capital a buyer repays, less the cost of selling', () => {
    const financed = { ...cash, deposit: 0 };
    const result = compareRentOrBuy(financed);
    // 1,200,000 over 120 months with no interest is the same 10,000 as the rent.
    expect(result.instalment).toBe(10_000);
    expect(result.years[0].buyer).toBeCloseTo(120_000, 6);
    expect(result.years[0].renter).toBe(0);
    // Selling costs of 10% take 120,000 of the 1,200,000 home.
    expect(compareRentOrBuy({ ...financed, sellingCosts: 10 }).years[0].buyer).toBeCloseTo(0, 6);
  });

  it('has the renter invest the cash a buyer needs, with transfer duty', () => {
    const result = rentOrBuy.compute(rentOrBuy.defaults);
    // 200,000 deposit + 33,786 duty on 2,000,000 + 75,000 of other costs.
    expect(figure(result, 'Cash needed to buy')).toBeCloseTo(308_786, 2);
    expect(result.tables[0].rows).toHaveLength(10);
    // Rent rises 6% a year: 15,000 × 1.06^9 in year ten.
    expect(result.tables[0].rows[9][1]).toBeCloseTo(15_000 * Math.pow(1.06, 9), 4);
  });

  it('names the winner either way', () => {
    expect(
      rentOrBuy.compute({ ...rentOrBuy.defaults, propertyGrowth: 9, years: 20 }).headline,
    ).toContain('buying leaves');
    expect(
      rentOrBuy.compute({ ...rentOrBuy.defaults, propertyGrowth: 0, rent: 9000, years: 3 })
        .headline,
    ).toContain('renting and investing leaves');
  });
});
