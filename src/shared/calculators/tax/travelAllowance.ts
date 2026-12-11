/**
 * The tax on a travel allowance next to the tax on a company car, for the
 * same vehicle and the same year of travel.
 *
 * Travel allowance: the business kilometres are costed on the SARS deemed
 * cost table (fixed cost for the vehicle's value spread over the year's
 * kilometres, plus fuel and maintenance), and what is left of the allowance is
 * taxed. Company car: 3.5% of the car's value a month is a taxable benefit,
 * reduced by the business share of the kilometres.
 */
import { normalTax } from '../../tax/incomeTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import { isNumber, numberText, percentText, rands } from '../maths';

export interface TravelAllowanceValues {
  [key: string]: number | boolean;
  vehicleValue: number;
  totalKm: number;
  businessKm: number;
  monthlyAllowance: number;
  maintenancePlan: boolean;
  taxableIncome: number;
  age: number;
}

const T = TAX_YEAR.travel;

/** The deemed-cost band a vehicle's value falls in. */
export function travelCostBand(vehicleValue: number) {
  return (
    T.costTable.find((band) => band.upTo !== null && vehicleValue <= band.upTo) ??
    T.costTable[T.costTable.length - 1]
  );
}

const VEHICLE = 'The vehicle and the travel';
const COMPARE = 'The two options';
const TAXPAYER = 'The employee';

export const travelAllowanceCalculator: CalculatorDefinition<TravelAllowanceValues> = {
  id: 'travel-allowance',
  title: 'Travel allowance or company car',
  area: 'tax',
  summary: 'Compares the tax on a travel allowance with a company car.',
  answers: 'Which costs me less tax: a travel allowance or a company car?',
  needs: [
    "The vehicle's value, including VAT",
    'Kilometres travelled in the year, and how many are for business',
    'The monthly travel allowance on offer',
    "The employee's other taxable income and age",
  ],
  gives: [
    'Tax on the travel allowance',
    'Tax on the company car',
    'The deemed cost of each business kilometre',
    'The working for each',
  ],
  fields: [
    {
      key: 'vehicleValue',
      label: 'Value of the vehicle, including VAT',
      kind: 'currency',
      group: VEHICLE,
    },
    {
      key: 'totalKm',
      label: 'Kilometres travelled in the year',
      kind: 'number',
      unit: 'km',
      group: VEHICLE,
    },
    {
      key: 'businessKm',
      label: 'Of which for business',
      kind: 'number',
      unit: 'km',
      group: VEHICLE,
      help: 'From a logbook. Travel between home and work is private.',
    },
    {
      key: 'monthlyAllowance',
      label: 'Travel allowance a month',
      kind: 'currency',
      group: COMPARE,
    },
    {
      key: 'maintenancePlan',
      label: 'The company car comes with a maintenance plan',
      kind: 'toggle',
      group: COMPARE,
    },
    {
      key: 'taxableIncome',
      label: 'Taxable income for the year, before either',
      kind: 'currency',
      group: TAXPAYER,
    },
    { key: 'age', label: 'Age at the end of the tax year', kind: 'number', group: TAXPAYER },
  ],
  defaults: {
    vehicleValue: 450000,
    totalKm: 30000,
    businessKm: 12000,
    monthlyAllowance: 8000,
    maintenancePlan: false,
    taxableIncome: 700000,
    age: 40,
  },
  problem(v) {
    if (!isNumber(v.vehicleValue) || v.vehicleValue <= 0) return "Enter the vehicle's value.";
    if (!isNumber(v.totalKm) || v.totalKm <= 0)
      return 'Enter the kilometres travelled in the year.';
    if (v.totalKm > 300000) return 'Enter 300,000 kilometres or fewer for the year.';
    if (!isNumber(v.businessKm) || v.businessKm < 0) {
      return 'Enter business kilometres of zero or more.';
    }
    if (v.businessKm > v.totalKm) {
      return 'Business kilometres cannot be more than the kilometres travelled.';
    }
    if (!isNumber(v.monthlyAllowance) || v.monthlyAllowance <= 0) {
      return 'Enter the monthly travel allowance.';
    }
    if (!isNumber(v.taxableIncome) || v.taxableIncome < 0) {
      return 'Enter a taxable income of zero or more.';
    }
    if (!isNumber(v.age) || v.age < 16 || v.age > 110) return 'Enter an age between 16 and 110.';
    return null;
  },
  compute(v) {
    const age = Math.round(v.age);
    const baseTax = normalTax(v.taxableIncome, age);
    const taxOn = (extra: number) => normalTax(v.taxableIncome + extra, age) - baseTax;
    const businessShare = v.businessKm / v.totalKm;

    // Travel allowance.
    const band = travelCostBand(v.vehicleValue);
    const fixedPerKm = band.fixed / v.totalKm;
    const costPerKm = fixedPerKm + band.fuel + band.maintenance;
    // Each step is in whole rands, so the tables add up as shown.
    const allowance = Math.round(v.monthlyAllowance * 12);
    const businessCost = Math.round(v.businessKm * costPerKm);
    const deduction = Math.min(allowance, businessCost);
    const allowanceTaxable = allowance - deduction;
    const allowanceTax = Math.round(taxOn(allowanceTaxable));
    const unusedCost = businessCost - deduction;

    // Company car.
    const monthlyRate = v.maintenancePlan
      ? T.companyCarMonthlyRateWithPlan
      : T.companyCarMonthlyRate;
    const benefit = Math.round(v.vehicleValue * monthlyRate * 12);
    const businessReduction = Math.round(benefit * businessShare);
    const carTaxable = benefit - businessReduction;
    const carTax = Math.round(taxOn(carTaxable));

    const difference = Math.abs(allowanceTax - carTax);
    const lower = allowanceTax <= carTax ? 'travel allowance' : 'company car';
    const paye = businessShare >= 0.8 ? T.payeInclusionMostlyBusiness : T.payeInclusion;

    const notes = [
      `Deemed cost table, company car rates and tax tables for the ${TAX_YEAR.label} tax year.`,
      `For a vehicle worth ${rands(v.vehicleValue)} the table gives a fixed cost of ${rands(band.fixed)} a year, R${band.fuel.toFixed(3)} a kilometre for fuel and R${band.maintenance.toFixed(3)} for maintenance. It assumes the employee pays for fuel and maintenance, and has the vehicle the whole year. Actual costs can be claimed instead where accurate records are kept.`,
      `The company car figure assumes the employer pays every cost of the car. ${percentText(monthlyRate * 100)} of its value is a taxable benefit each month, reduced on assessment by the business share of the kilometres.`,
      'Both need a logbook of business travel. Without one the whole allowance, or the whole benefit, is taxed.',
      `Through the year the employer withholds PAYE on ${percentText(paye * 100)} of the allowance or the benefit. The figures here are the tax for the full year, settled on assessment.`,
      'This compares the tax only. With an allowance the employee owns the vehicle and carries its finance, insurance, fuel and repairs; with a company car the employer does.',
    ];
    if (unusedCost > 0) {
      notes.push(
        `The business travel costs ${rands(businessCost)} on the table, ${rands(unusedCost)} more than the allowance. The deduction stops at the allowance.`,
      );
    }
    if (v.businessKm === 0) {
      notes.push('With no business travel, the whole allowance and the whole benefit are taxed.');
    }

    return {
      headline:
        difference < 1
          ? `On these figures the travel allowance and the company car add the same ${rands(carTax)} to the year's tax.`
          : `On these figures the travel allowance adds ${rands(allowanceTax)} to the year's tax and the company car ${rands(carTax)}: the ${lower} costs ${rands(difference)} less in tax.`,
      figures: [
        {
          label: 'Tax on the travel allowance',
          value: allowanceTax,
          format: 'currency',
          tone: allowanceTax <= carTax ? 'ok' : 'warn',
          meta: `${rands(allowanceTaxable)} of the ${rands(allowance)} allowance is taxed`,
        },
        {
          label: 'Tax on the company car',
          value: carTax,
          format: 'currency',
          tone: carTax < allowanceTax ? 'ok' : 'warn',
          meta: `${rands(carTaxable)} of the ${rands(benefit)} benefit is taxed`,
        },
        { label: 'Difference in tax for the year', value: difference, format: 'currency' },
        { label: 'Business share of the travel', value: businessShare * 100, format: 'percent' },
        {
          label: 'Allowance kept after tax',
          value: allowance - allowanceTax,
          format: 'currency',
          meta: 'Before the costs of running the vehicle',
        },
      ],
      tables: [
        {
          title: 'Travel allowance',
          columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Allowance for the year', allowance],
            [
              `${numberText(v.businessKm)} business kilometres at R${costPerKm.toFixed(2)} each`,
              businessCost,
            ],
            ['Less: deduction, up to the allowance', -deduction],
            ['Allowance taxed', allowanceTaxable],
            ['Tax on it', allowanceTax],
          ],
        },
        {
          title: 'Company car',
          columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
          rows: [
            [`Benefit at ${percentText(monthlyRate * 100)} a month`, benefit],
            [`Less: business share of ${percentText(businessShare * 100)}`, -businessReduction],
            ['Benefit taxed', carTaxable],
            ['Tax on it', carTax],
          ],
        },
      ],
      notes,
    };
  },
};
