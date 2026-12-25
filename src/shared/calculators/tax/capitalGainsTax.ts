/**
 * Capital gains tax on the sale of one asset, for an individual, a company or
 * a trust, with the exclusions that apply.
 */
import { medicalSchemeCredit, normalTax } from '../../tax/incomeTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition, CalculatorTable } from '../types';
import { isNumber, percentText, rands } from '../maths';

export interface CapitalGainsTaxValues {
  [key: string]: number | string;
  owner: string;
  asset: string;
  proceeds: number;
  baseCost: number;
  otherGains: number;
  taxableIncome: number;
  age: number;
  medicalMembers: number;
}

const individual = (v: CapitalGainsTaxValues) => v.owner === 'individual';
const CG = TAX_YEAR.capitalGains;

export const capitalGainsTaxCalculator: CalculatorDefinition<CapitalGainsTaxValues> = {
  id: 'capital-gains-tax',
  title: 'Capital gains tax',
  area: 'tax',
  summary: 'Works out the tax on selling an asset, with the exclusions that apply.',
  answers: 'How much tax will I pay if I sell this?',
  needs: [
    'What the asset sells for',
    'What it cost, with improvements and transaction costs',
    "The owner's other taxable income and age",
  ],
  gives: [
    'Capital gain and the exclusions used',
    'Tax on the gain',
    'What is kept after tax',
    'The working, line by line',
  ],
  fields: [
    {
      key: 'owner',
      label: 'Who owns the asset',
      kind: 'select',
      options: [
        { value: 'individual', label: 'An individual' },
        { value: 'company', label: 'A company' },
        { value: 'trust', label: 'A trust' },
      ],
    },
    {
      key: 'asset',
      label: 'The asset',
      kind: 'select',
      visible: individual,
      options: [
        { value: 'other', label: 'Shares, unit trusts, a second property or another asset' },
        { value: 'primary-residence', label: 'The home the owner lives in' },
      ],
    },
    { key: 'proceeds', label: 'Selling price', kind: 'currency' },
    {
      key: 'baseCost',
      label: 'Base cost',
      kind: 'currency',
      help: 'What it cost, plus improvements and the costs of buying and selling it.',
    },
    {
      key: 'otherGains',
      label: 'Other capital gains this tax year',
      kind: 'currency',
      visible: individual,
      help: 'After losses. They use the annual exclusion first.',
    },
    {
      key: 'taxableIncome',
      label: 'Taxable income this year, before the gain',
      kind: 'currency',
      visible: individual,
    },
    {
      key: 'age',
      label: 'Age at the end of the tax year',
      kind: 'number',
      visible: individual,
    },
    {
      key: 'medicalMembers',
      label: 'People on the medical scheme',
      kind: 'number',
      assumption: true,
      help: 'The taxpayer and dependants. Leave at zero for no medical scheme credit.',
      visible: individual,
    },
  ],
  defaults: {
    medicalMembers: 0,
    owner: 'individual',
    asset: 'other',
    proceeds: 1500000,
    baseCost: 800000,
    otherGains: 0,
    taxableIncome: 600000,
    age: 45,
  },
  problem(v) {
    if (!isNumber(v.proceeds) || v.proceeds < 0) return 'Enter the selling price.';
    if (!isNumber(v.baseCost) || v.baseCost < 0) return 'Enter the base cost.';
    if (v.proceeds === 0 && v.baseCost === 0) return 'Enter the selling price and the base cost.';
    if (!individual(v)) return null;
    if (!isNumber(v.otherGains) || v.otherGains < 0) return 'Enter other gains of zero or more.';
    if (!isNumber(v.taxableIncome) || v.taxableIncome < 0) {
      return 'Enter a taxable income of zero or more.';
    }
    const members = v.medicalMembers ?? 0;
    if (!Number.isInteger(members) || members < 0 || members > 20) {
      return 'Enter between 0 and 20 people on the medical scheme.';
    }
    if (!isNumber(v.age) || v.age < 16 || v.age > 110) return 'Enter an age between 16 and 110.';
    return null;
  },
  compute(v) {
    const gain = v.proceeds - v.baseCost;
    const yearNote = `Exclusions, inclusion rates and tax tables for the ${TAX_YEAR.label} tax year.`;

    if (gain <= 0) {
      return {
        headline:
          gain === 0
            ? 'The asset sells for its base cost, so there is no gain and no tax.'
            : `The sale makes a capital loss of ${rands(-gain)}, so no tax is payable on it.`,
        figures: [
          { label: 'Capital loss', value: -gain, format: 'currency' },
          { label: 'Capital gains tax', value: 0, format: 'currency', tone: 'ok' },
          { label: 'Kept after tax', value: v.proceeds, format: 'currency' },
        ],
        tables: [],
        notes: [
          yearNote,
          'A capital loss is set off against capital gains of the same year, and what is left carries forward to later years. It cannot be set off against income.',
          ...(individual(v) && v.asset === 'primary-residence'
            ? [
                `A loss on the home the owner lives in is disregarded up to ${rands(CG.primaryResidenceExclusion)}.`,
              ]
            : []),
        ],
      };
    }

    const working: CalculatorTable = {
      title: 'How the tax is worked out',
      columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
      rows: [
        ['Selling price', v.proceeds],
        ['Less: base cost', -v.baseCost],
        ['Capital gain', gain],
      ],
    };

    let tax: number;
    let exclusions = 0;
    let included: number;
    const notes = [yearNote];

    if (individual(v)) {
      const age = Math.round(v.age);
      const homeExclusion =
        v.asset === 'primary-residence' ? Math.min(gain, CG.primaryResidenceExclusion) : 0;
      const otherGains = Math.max(0, v.otherGains);
      const exclusionLeft = Math.max(0, CG.annualExclusion - otherGains);
      const annualExclusion = Math.min(gain - homeExclusion, exclusionLeft);
      exclusions = homeExclusion + annualExclusion;
      const rate = CG.inclusionRate.individual;
      included = (gain - exclusions) * rate;
      // Other gains above the exclusion are already in this year's taxable income.
      const before = v.taxableIncome + Math.max(0, otherGains - CG.annualExclusion) * rate;
      const credit = medicalSchemeCredit(v.medicalMembers ?? 0);
      tax = normalTax(before + included, age, credit) - normalTax(before, age, credit);

      if (homeExclusion > 0) {
        working.rows.push(['Less: primary residence exclusion', -homeExclusion]);
      }
      working.rows.push(
        ['Less: annual exclusion', -annualExclusion],
        [`Included in taxable income at ${percentText(rate * 100)}`, included],
        ['Tax on the gain', tax],
      );
      notes.push(
        `The first ${rands(CG.annualExclusion)} of an individual's net gains each year is excluded, and ${percentText(rate * 100)} of the rest is added to taxable income and taxed at the owner's rates.`,
      );
      if (v.asset === 'primary-residence') {
        notes.push(
          `The first ${rands(CG.primaryResidenceExclusion)} of the gain on the home the owner lives in is excluded. This assumes one owner, who lived in it the whole time and did not use part of it for business.`,
        );
      }
      notes.push(
        'The tax is the difference between the tax on the income with the gain and without it, so a gain that pushes income into a higher bracket is taxed at both rates.',
      );
    } else {
      const isCompany = v.owner === 'company';
      const rate = isCompany ? CG.inclusionRate.company : CG.inclusionRate.trust;
      const taxRate = isCompany ? TAX_YEAR.companyTaxRate : TAX_YEAR.trustTaxRate;
      included = gain * rate;
      tax = included * taxRate;
      working.rows.push(
        [`Included in taxable income at ${percentText(rate * 100)}`, included],
        [`Tax at ${percentText(taxRate * 100)}`, tax],
      );
      notes.push(
        isCompany
          ? `A company has no annual exclusion: ${percentText(rate * 100)} of the gain is taxed at the company rate of ${percentText(taxRate * 100)}. Dividends tax when the proceeds are paid out to shareholders is not included.`
          : `A trust has no annual exclusion: ${percentText(rate * 100)} of the gain is taxed at ${percentText(taxRate * 100)}. A gain the trustees vest in a beneficiary in the same year is taxed in the beneficiary's hands instead, usually at a lower rate.`,
      );
    }
    notes.push(
      'A gain on an asset bought before 1 October 2001 is measured from its value on that date. Provisional tax may be due on the gain before the return is filed.',
    );

    const kept = v.proceeds - tax;
    return {
      headline: `The sale makes a capital gain of ${rands(gain)}. Tax on it is ${rands(tax)}, or ${percentText((tax / gain) * 100)} of the gain, leaving ${rands(kept)} of the selling price.`,
      figures: [
        { label: 'Capital gain', value: gain, format: 'currency' },
        ...(individual(v)
          ? [{ label: 'Excluded', value: exclusions, format: 'currency' as const }]
          : []),
        { label: 'Added to taxable income', value: included, format: 'currency' },
        { label: 'Capital gains tax', value: tax, format: 'currency', tone: 'warn' },
        {
          label: 'Tax as a share of the gain',
          value: (tax / gain) * 100,
          format: 'percent',
        },
        { label: 'Kept after tax', value: kept, format: 'currency', tone: 'ok' },
      ],
      tables: [working],
      notes,
    };
  },
};
