import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Step2Funding } from '../retirement/Step2Funding';
import { Step3Timeline } from '../retirement/Step3Timeline';
import { Step4Financial } from '../retirement/Step4Financial';
import * as retirement from '../retirement/model';
import { Step2BenefitType } from '../employeeBenefits/Step2BenefitType';
import { Step3Budget } from '../employeeBenefits/Step3Budget';
import { Step4Workforce } from '../employeeBenefits/Step4Workforce';
import * as benefits from '../employeeBenefits/model';
import { Step2Preferences } from '../medicalAid/Step2Preferences';
import { Step3History } from '../medicalAid/Step3History';
import { Step4Health } from '../medicalAid/Step4Health';
import * as medical from '../medicalAid/model';
import { Step2Personal } from '../risk/Step2Personal';
import { Step3Health } from '../risk/Step3Health';
import { getInitialPersonalDetails } from '../risk/model';

function choose(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function funding(selectedProduct: string) {
  const props = {
    selectedProduct,
    raContribution: {
      ...retirement.getInitialRA(),
      contribution_type: 'both',
      monthly_amount: '750',
      lump_sum_amount: '900',
    },
    preservation: retirement.getInitialPreservation(),
    notSureContext: retirement.getInitialNotSure(),
    onChangeRA: vi.fn(),
    onChangePreservation: vi.fn(),
    onChangeNotSure: vi.fn(),
  };
  render(<Step2Funding {...props} />);
  return props;
}

it('drops an obsolete lump sum when switching to monthly contributions', () => {
  const props = funding('ra');
  choose('Monthly contribution');
  expect(props.onChangeRA).toHaveBeenCalledWith({
    ...props.raContribution,
    contribution_type: 'monthly',
    lump_sum_amount: '',
  });
});

it.each(['pension', 'provident'])('routes a %s transfer to preservation', (fund) => {
  const props = funding(fund + '_preservation');
  expect(screen.getByText(new RegExp(fund + ' fund'))).toBeTruthy();
  choose('Yes');
  expect(props.onChangePreservation).toHaveBeenCalledWith({
    ...props.preservation,
    is_transferring: true,
  });
});

it('records uncertainty about contributions in the adviser questions', () => {
  const props = funding('not_sure');
  choose('Not sure');
  expect(props.onChangeNotSure).toHaveBeenCalledWith({
    ...props.notSureContext,
    want_monthly_contributions: 'not_sure',
  });
});

it('removes the old fund description when membership changes', () => {
  const onChange = vi.fn();
  const timeline = {
    ...retirement.getInitialTimeline(),
    member_of_retirement_fund: true,
    fund_details: 'Company fund',
  };
  render(<Step3Timeline timeline={timeline} onChange={onChange} />);
  choose('No');
  expect(onChange).toHaveBeenCalledWith({
    ...timeline,
    member_of_retirement_fund: false,
    fund_details: '',
  });
});

it('retains retirement savings when selecting a tax band', () => {
  const onChange = vi.fn();
  const financial = { ...retirement.getInitialFinancial(), current_retirement_savings: '2500' };
  render(<Step4Financial financial={financial} onChange={onChange} />);
  choose('Below 18%');
  expect(onChange).toHaveBeenCalledWith({ ...financial, tax_bracket: 'below_18' });
});

it('encodes integrated benefits as one choice', () => {
  const onChange = vi.fn();
  render(<Step2BenefitType selected="risk_only" onChange={onChange} />);
  choose(/Both Retirement and Risk/);
  expect(onChange).toHaveBeenCalledWith('both');
});

it('clears an employer budget when switching to guidance', () => {
  const onChange = vi.fn();
  const budget = { ...benefits.getInitialBudget(), monthly_budget: '1200' };
  render(<Step3Budget budget={budget} onChange={onChange} />);
  choose(/Adviser guidance/);
  expect(onChange).toHaveBeenCalledWith({
    ...budget,
    monthly_budget: '',
    budget_adviser_assist: true,
  });
});

it('keeps the workforce age band when choosing manual work', () => {
  const onChange = vi.fn();
  const workforce = { ...benefits.getInitialWorkforce(), average_age_band: 'mixed' };
  render(<Step4Workforce workforce={workforce} onChange={onChange} />);
  choose(/Manual/);
  expect(onChange).toHaveBeenCalledWith({ ...workforce, workforce_type: 'manual' });
});

it('retains the province when changing medical cover', () => {
  const onChange = vi.fn();
  const preferences = { ...medical.getInitialPreferences(), province: 'Gauteng' };
  render(<Step2Preferences preferences={preferences} onChange={onChange} />);
  choose(/Hospital-only/);
  expect(onChange).toHaveBeenCalledWith({ ...preferences, cover_type: 'hospital_only' });
});

it('asks about late joining from age 35 and removes former scheme details on opting out', () => {
  const onChange = vi.fn();
  const history = {
    ...medical.getInitialHistory(),
    current_status: 'currently_on',
    current_scheme: 'Example',
    current_plan: 'Silver',
  };
  const view = render(<Step3History history={history} mainMemberAge={34} onChange={onChange} />);
  expect(screen.queryByText(/Since turning 35/)).toBeNull();
  view.rerender(<Step3History history={history} mainMemberAge={35} onChange={onChange} />);
  expect(screen.getByText(/Since turning 35/)).toBeTruthy();
  choose(/not currently on/);
  expect(onChange).toHaveBeenCalledWith({
    ...history,
    current_status: 'not_currently_on',
    current_scheme: '',
    current_plan: '',
  });
});

it('removes member and condition information when chronic cover is deselected', () => {
  const onChange = vi.fn();
  const health = {
    has_chronic_conditions: true,
    selected_conditions: ['Asthma'],
    applies_to_members: ['Child'],
    notes: 'Inhaler',
  };
  render(<Step4Health memberLabels={['Main', 'Child']} health={health} onChange={onChange} />);
  choose('Main');
  expect(onChange).toHaveBeenCalledWith({ ...health, applies_to_members: ['Child', 'Main'] });
  choose('No');
  expect(onChange).toHaveBeenLastCalledWith({
    ...medical.getInitialHealth(),
    has_chronic_conditions: false,
  });
});

it('flags net income above gross on a risk quote', () => {
  const details = {
    ...getInitialPersonalDetails(),
    income_gross_monthly: '1000',
    income_net_monthly: '2000',
  };
  const view = render(<Step2Personal details={details} onChange={vi.fn()} />);
  expect(screen.getByText(/Net income is usually/)).toBeTruthy();
  view.rerender(
    <Step2Personal details={{ ...details, income_net_monthly: '950' }} onChange={vi.fn()} />,
  );
  expect(screen.queryByText(/Net income is usually/)).toBeNull();
});

it('clears free text as well as presets when no conditions are declared', () => {
  const onChange = vi.fn();
  render(
    <Step3Health
      disclosures={{ has_conditions: true, selected_conditions: ['Asthma'], free_text: 'Other' }}
      onChange={onChange}
    />,
  );
  choose('None');
  expect(onChange).toHaveBeenCalledWith({
    has_conditions: false,
    selected_conditions: [],
    free_text: '',
  });
});
