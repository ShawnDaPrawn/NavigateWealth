/**
 * One card per kind of policy a client holds: how many, what they cost a
 * month, and the figure that matters for the kind.
 *
 * The amounts come from the same sums as the totals at the top of the page
 * (`policyFields.ts`), so the cards add up to them.
 */
import { fmt } from './format';
import {
  type MonthlyPremiums,
  type PoliciesByKind,
  investmentValueOf,
  medicalDependants,
  ownCover,
  retirementValueOf,
} from './policyFields';

export interface CategoryKPI {
  categoryId: string;
  label: string;
  policyCount: number;
  monthlyPremium: number;
  /** Primary headline metric value (formatted) */
  headlineValue: string;
  /** Primary headline metric label */
  headlineLabel: string;
  /** Additional sub-metrics */
  metrics: Array<{ label: string; value: string; highlight?: boolean }>;
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

const cover = (label: string, amount: number) => ({
  label,
  value: amount > 0 ? fmt(amount) : 'None',
  highlight: amount === 0,
});

const perMonth = (label: string, amount: number) => ({
  label,
  value: amount > 0 ? `${fmt(amount)}/m` : '-',
});

export function deriveCategoryKPIs(
  policies: PoliciesByKind,
  premiums: MonthlyPremiums,
): CategoryKPI[] {
  const {
    risk = [],
    medical = [],
    retirement = [],
    investment = [],
    employee = [],
    estate = [],
  } = policies;
  const dependants = medicalDependants(medical);
  const kinds: Omit<CategoryKPI, 'policyCount'>[] = [
    {
      categoryId: 'risk',
      label: 'Risk Planning',
      monthlyPremium: premiums.risk,
      // Cover totals are the client's own cover: business cover is left out.
      headlineValue: fmt(ownCover(risk, 'risk_life_cover')),
      headlineLabel: 'Total Life Cover',
      metrics: [
        cover('Disability Cover', ownCover(risk, 'risk_disability')),
        cover('Severe Illness', ownCover(risk, 'risk_severe_illness')),
      ],
    },
    {
      categoryId: 'medical',
      label: 'Medical Aid',
      monthlyPremium: premiums.medical,
      headlineValue: plural(medical.length, 'Plan'),
      headlineLabel: 'Active Medical Coverage',
      metrics: [
        {
          label: 'Dependants Covered',
          value: dependants === undefined ? 'Not recorded' : String(dependants),
        },
        perMonth('Monthly Premium', premiums.medical),
      ],
    },
    {
      categoryId: 'retirement',
      label: 'Retirement',
      monthlyPremium: premiums.retirement,
      headlineValue: fmt(retirementValueOf(retirement)),
      headlineLabel: 'Portfolio Value',
      metrics: [
        perMonth('Monthly Contribution', premiums.retirement),
        { label: 'Fund Count', value: String(retirement.length) },
      ],
    },
    {
      categoryId: 'investment',
      label: 'Investments',
      monthlyPremium: premiums.investment,
      headlineValue: fmt(investmentValueOf(investment)),
      headlineLabel: 'Portfolio Value',
      metrics: [
        perMonth('Monthly Contribution', premiums.investment),
        { label: 'Portfolios', value: String(investment.length) },
      ],
    },
    {
      categoryId: 'employee',
      label: 'Employee Benefits',
      monthlyPremium: premiums.employee,
      headlineValue: plural(employee.length, 'Benefit'),
      headlineLabel: 'Active Benefits',
      metrics: [perMonth('Monthly Premium', premiums.employee)],
    },
    {
      categoryId: 'estate',
      label: 'Estate Planning',
      monthlyPremium: premiums.estate,
      headlineValue: 'In Place',
      headlineLabel: 'Estate Plan Status',
      metrics: [{ label: 'Documents', value: String(estate.length) }],
    },
  ];
  return kinds
    .map((kind) => ({ ...kind, policyCount: policies[kind.categoryId]?.length ?? 0 }))
    .filter((kind) => kind.policyCount > 0);
}
