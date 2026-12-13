/**
 * Vehicle finance: the instalment with a deposit and a balloon payment, and
 * what the balloon costs.
 */
import type { CalculatorDefinition, CalculatorTable } from '../types';
import { durationText, isNumber, percentProblem, percentText, rands, rate } from '../maths';

export interface VehicleFinanceValues {
  [key: string]: number;
  price: number;
  deposit: number;
  interestRate: number;
  termMonths: number;
  balloonPercent: number;
  initiationFee: number;
  monthlyFee: number;
}

/**
 * The level instalment on `principal` that leaves `balloon` owing after
 * `months`. With no balloon it is the ordinary loan instalment.
 */
export function instalmentWithBalloon(
  principal: number,
  annualRate: number,
  months: number,
  balloon: number,
): number {
  if (months <= 0) return 0;
  const monthly = annualRate / 12;
  if (Math.abs(monthly) < 1e-9) return (principal - balloon) / months;
  const growth = Math.pow(1 + monthly, months);
  return ((principal * growth - balloon) * monthly) / (growth - 1);
}

interface Deal {
  instalment: number;
  interest: number;
  balloon: number;
}

function deal(principal: number, annualRate: number, months: number, balloon: number): Deal {
  const instalment = instalmentWithBalloon(principal, annualRate, months, balloon);
  return { instalment, balloon, interest: instalment * months + balloon - principal };
}

export const vehicleFinanceCalculator: CalculatorDefinition<VehicleFinanceValues> = {
  id: 'vehicle-finance',
  title: 'Vehicle finance',
  area: 'debt',
  summary: 'Works out a vehicle instalment with a deposit and a balloon payment.',
  answers: 'What will the car cost me a month, and in all?',
  needs: [
    'Price of the vehicle and the deposit',
    'Interest rate and term',
    'Any balloon payment, and the fees',
  ],
  gives: [
    'Monthly instalment',
    'Interest and the total cost',
    'What a balloon saves each month and costs in the end',
  ],
  fields: [
    { key: 'price', label: 'Price of the vehicle', kind: 'currency' },
    { key: 'deposit', label: 'Deposit', kind: 'currency', help: 'Cash and any trade-in value.' },
    { key: 'interestRate', label: 'Interest rate', kind: 'percent' },
    { key: 'termMonths', label: 'Term', kind: 'number', unit: 'months' },
    {
      key: 'balloonPercent',
      label: 'Balloon payment',
      kind: 'percent',
      help: 'A share of the price left owing and paid in one amount at the end.',
    },
    {
      key: 'initiationFee',
      label: 'Initiation fee',
      kind: 'currency',
      decimals: 2,
      help: 'Charged once and added to the loan.',
      assumption: true,
    },
    {
      key: 'monthlyFee',
      label: 'Monthly service fee',
      kind: 'currency',
      decimals: 2,
      assumption: true,
    },
  ],
  defaults: {
    price: 450000,
    deposit: 45000,
    interestRate: 11.75,
    termMonths: 72,
    balloonPercent: 20,
    initiationFee: 1207.5,
    monthlyFee: 69,
  },
  problem(v) {
    if (!isNumber(v.price) || v.price <= 0) return 'Enter the price of the vehicle.';
    if (!isNumber(v.deposit) || v.deposit < 0) return 'Enter a deposit of zero or more.';
    if (v.deposit >= v.price) return 'Enter a deposit smaller than the price.';
    if (!isNumber(v.termMonths) || v.termMonths < 6 || v.termMonths > 96) {
      return 'Enter a term between 6 and 96 months.';
    }
    if (
      !isNumber(v.initiationFee) ||
      v.initiationFee < 0 ||
      !isNumber(v.monthlyFee) ||
      v.monthlyFee < 0
    ) {
      return 'Enter fees of zero or more.';
    }
    const rates =
      percentProblem(v.interestRate, 'an interest rate', 0, 50) ??
      percentProblem(v.balloonPercent, 'a balloon', 0, 50);
    if (rates) return rates;
    if (rate(v.balloonPercent) * v.price >= v.price - v.deposit + v.initiationFee) {
      return 'The balloon is as large as the loan. Enter a smaller balloon or deposit.';
    }
    return null;
  },
  compute(v) {
    const months = Math.round(v.termMonths);
    const annual = rate(v.interestRate);
    const principal = v.price - v.deposit + v.initiationFee;
    const balloon = rate(v.balloonPercent) * v.price;
    const chosen = deal(principal, annual, months, balloon);
    const plain = deal(principal, annual, months, 0);
    const monthlyCost = chosen.instalment + v.monthlyFee;
    const fees = v.initiationFee + v.monthlyFee * months;
    const totalCost = v.deposit + chosen.instalment * months + balloon + v.monthlyFee * months;

    const table: CalculatorTable = {
      title: 'What is still owed',
      columns: [
        { label: 'End of year', format: 'number' },
        { label: 'Paid in instalments', format: 'currency' },
        { label: 'Still owed', format: 'currency' },
      ],
      rows: [],
    };
    let balance = principal;
    for (let month = 1; month <= months; month++) {
      balance = balance * (1 + annual / 12) - chosen.instalment;
      if (month % 12 === 0 || month === months) {
        table.rows.push([Math.ceil(month / 12), chosen.instalment * month, Math.max(0, balance)]);
      }
    }

    const notes = [
      `Interest at ${percentText(v.interestRate)} a year, compounded monthly and fixed for the term, on ${rands(principal)}: the price less the deposit, plus the initiation fee.`,
      'Instalments are paid at the end of each month. Insurance, licensing, fuel and maintenance are not included.',
    ];
    if (balloon > 0) {
      notes.push(
        `The balloon of ${rands(balloon)} is owed in one amount when the term ends: paid in cash, refinanced, or settled by selling or trading in the vehicle. Interest is charged on it for the whole term, which is why it costs ${rands(chosen.interest - plain.interest)} more in interest than the same loan with no balloon.`,
        'Where the vehicle is worth less than the balloon at the end, the difference has to be found in cash.',
      );
    }

    return {
      headline:
        balloon > 0
          ? `The instalment is ${rands(monthlyCost)} a month with fees, and ${rands(balloon)} is still owed at the end of ${durationText(months)}. With no balloon it would be ${rands(plain.instalment + v.monthlyFee)} a month and nothing owed.`
          : `The instalment is ${rands(monthlyCost)} a month with fees over ${durationText(months)}, and the vehicle costs ${rands(totalCost)} in all.`,
      figures: [
        {
          label: 'Monthly instalment',
          value: monthlyCost,
          format: 'currency',
          meta: `${rands(chosen.instalment)} plus the ${rands(v.monthlyFee)} service fee`,
        },
        ...(balloon > 0
          ? [
              {
                label: 'Balloon owed at the end',
                value: balloon,
                format: 'currency' as const,
                tone: 'warn' as const,
              },
            ]
          : []),
        { label: 'Interest over the term', value: chosen.interest, format: 'currency' },
        { label: 'Fees over the term', value: fees, format: 'currency' },
        {
          label: 'Total cost of the vehicle',
          value: totalCost,
          format: 'currency',
          meta: 'Deposit, instalments, fees and any balloon',
        },
        ...(balloon > 0
          ? [
              {
                label: 'Saved each month by the balloon',
                value: plain.instalment - chosen.instalment,
                format: 'currency' as const,
              },
              {
                label: 'Extra interest because of it',
                value: chosen.interest - plain.interest,
                format: 'currency' as const,
                tone: 'warn' as const,
              },
            ]
          : []),
      ],
      tables: [table],
      notes,
    };
  },
};
