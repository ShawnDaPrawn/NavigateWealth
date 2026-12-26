import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { RetirementQuoteWizard } from '../RetirementQuoteWizard';
import { MedicalAidQuoteWizard } from '../MedicalAidQuoteWizard';
import * as medical from '../medicalAid/model';
import * as retirement from '../retirement/model';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../utils/supabase/info', () => ({ projectId: 'test', publicAnonKey: 'test' }));

const contact = {
  firstName: ' Kim ',
  lastName: ' Example ',
  email: ' kim@example.test ',
  phone: ' 0123456789 ',
  onSuccess: vi.fn(),
};
const send = vi.fn();
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const next = () => fireEvent.click(button('Next'));
const change = (placeholder: string, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
const submit = () => fireEvent.click(button('Submit Quote Request'));
async function submission() {
  await waitFor(() => expect(contact.onSuccess).toHaveBeenCalledOnce());
  const [url, options] = send.mock.calls.at(-1)!;
  expect(url).toMatch(/\/quote-request\/submit$/);
  expect(options.method).toBe('POST');
  const body = JSON.parse(options.body);
  expect(body).toMatchObject({
    firstName: 'Kim',
    lastName: 'Example',
    email: 'kim@example.test',
    phone: '0123456789',
    stage: 'full',
  });
  return body;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'fetch',
    send.mockReset().mockResolvedValue({ ok: true, json: async () => ({ success: true }) }),
  );
});
afterEach(() => {
  retirement.clearDraft();
  medical.clearDraft();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('requires both RA inputs, accepts adviser assistance and sends edited figures only after retry', async () => {
  render(<RetirementQuoteWizard {...contact} parentSubmissionId="initial" />);
  fireEvent.click(screen.getByText('Retirement Annuity (RA)'));
  next();
  expect(button('Next').disabled).toBe(true);
  fireEvent.click(button('Both'));
  change('3,000', '3500');
  expect(button('Next').disabled).toBe(true);
  fireEvent.click(screen.getAllByText('Adviser assist')[1]);
  next();
  change('e.g. 38', '42');
  expect(button('Next').disabled).toBe(true);
  change('e.g. 65', '63');
  next();
  change('45,000', '48000');
  change('32,000', '34000');
  fireEvent.click(button('18–31%'));
  next();
  fireEvent.click(screen.getAllByText('Edit')[3]);
  change('32,000', '36000');
  next();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  send.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Try later' }) });
  submit();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Try later'));
  expect(contact.onSuccess).not.toHaveBeenCalled();
  expect(retirement.loadDraft()?.currentStep).toBe(5);
  submit();
  expect(await submission()).toMatchObject({
    service: 'retirement-planning',
    parentSubmissionId: 'initial',
    productDetails: {
      selected_product_id: 'ra',
      funding: { monthly: { amount_per_month: 3500 }, lump_sum: { adviser_assist: true } },
      timeline: { current_age: 42, planned_retirement_age: 63 },
      financial_snapshot: {
        income_gross_monthly: 48000,
        income_net_monthly: 36000,
        tax_bracket: '18–31%',
      },
    },
  });
  expect(retirement.loadDraft()).toBeNull();
});

it.each(['pension_preservation', 'provident_preservation', 'not_sure'])(
  'resumes a %s draft without including stale annuity inputs',
  async (product) => {
    const context = {
      currently_employed: true,
      leaving_employer_fund: true,
      want_monthly_contributions: 'no',
    };
    const unsure = product === 'pension_preservation';
    retirement.saveDraft({
      currentStep: 5,
      selected_product: product,
      ra_contribution: {
        ...retirement.getInitialRA(),
        contribution_type: 'monthly',
        monthly_amount: '9999',
      },
      preservation: {
        is_transferring: true,
        transfer_amount: '250,000',
        transfer_not_sure: unsure,
      },
      not_sure_context: context,
      timeline: {
        current_age: '46',
        planned_retirement_age: '65',
        member_of_retirement_fund: true,
        fund_details: 'Employer fund',
      },
      financial: {
        income_gross_monthly: '45,000',
        income_net_monthly: '32,000',
        current_retirement_savings: '500,000',
        tax_bracket: 'not_sure',
      },
    });
    render(<RetirementQuoteWizard {...contact} />);
    submit();
    const body = await submission();
    expect(body).not.toHaveProperty('parentSubmissionId');
    expect(body.productDetails.funding).toEqual(
      product === 'not_sure'
        ? context
        : {
            is_transferring: true,
            transfer_amount: unsure ? null : 250000,
            transfer_not_sure: unsure,
          },
    );
    expect(body.productDetails.financial_snapshot.current_retirement_savings).toBe(500000);
  },
);

it('returns an outdated annuity review to the timeline and allows corrections', () => {
  retirement.saveDraft({
    currentStep: 5,
    selected_product: 'ra',
    ra_contribution: {
      ...retirement.getInitialRA(),
      contribution_type: 'monthly',
      monthly_amount: '2000',
    },
    preservation: retirement.getInitialPreservation(),
    not_sure_context: retirement.getInitialNotSure(),
    timeline: {
      ...retirement.getInitialTimeline(),
      current_age: '60',
      planned_retirement_age: '55',
    },
    financial: retirement.getInitialFinancial(),
  });
  render(<RetirementQuoteWizard {...contact} />);
  expect(button('Next').disabled).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('planned retirement age');
  change('e.g. 65', '65');
  expect(button('Next').disabled).toBe(false);
});

it('checks birth dates even on a restored review, without excluding newborns', () => {
  medical.saveDraft({
    currentStep: 5,
    members: {
      membership_type: 'family',
      main: { age: '35', dob: '' },
      spouse: { age: '32', dob: '' },
      children: [{ age: '0', dob: '2099-05-15' }],
    },
    health: { ...medical.getInitialHealth(), has_chronic_conditions: false },
    preferences: medical.getInitialPreferences(),
    medical_aid_history: medical.getInitialHistory(),
  });
  const { container } = render(<MedicalAidQuoteWizard {...contact} />);
  expect(button('Next').disabled).toBe(true);
  const dates = container.querySelectorAll<HTMLInputElement>('input[type=date]');
  fireEvent.change(dates[2], { target: { value: '' } });
  expect(button('Next').disabled).toBe(false);
  fireEvent.change(dates[0], { target: { value: '2099-05-15' } });
  expect(button('Next').disabled).toBe(true);
  fireEvent.change(dates[0], { target: { value: '1991-05-15' } });
  expect(button('Next').disabled).toBe(false);
});

it.each([34, 35])('uses the right medical history and family fields at age %i', async (age) => {
  const family = age === 35;
  medical.saveDraft({
    currentStep: 3,
    members: {
      membership_type: family ? 'family' : 'main_only',
      main: { age: String(age), dob: '' },
      spouse: { age: '36', dob: '' },
      children: [{ age: '', dob: '2020-01-02' }],
    },
    preferences: {
      cover_type: 'hospital_only',
      network: 'open_access',
      budget_band: 'under_2500',
      province: 'Gauteng',
    },
    medical_aid_history: {
      current_status: family ? 'currently_on' : 'not_currently_on',
      current_scheme: 'Bonitas',
      current_plan: 'Example',
      current_tenure_band: '3_plus_years',
      time_without_sa_medical_aid: 'never_had',
      lpj_time_off_since_35: '',
    },
    health: {
      has_chronic_conditions: family,
      selected_conditions: family ? ['Asthma'] : [],
      applies_to_members: family ? ['Main'] : [],
      notes: '',
    },
  });
  render(<MedicalAidQuoteWizard {...contact} />);
  expect(button('Next').disabled).toBe(family);
  if (family) fireEvent.click(screen.getByText('0 months (never off since 35)'));
  next();
  next();
  submit();
  const { productDetails: details } = await submission();
  expect(details.preferences).toMatchObject({
    cover_type: 'Hospital-only',
    budget_band: 'Under R2,500',
  });
  expect(details.members.main).toEqual({ age, dob: null });
  if (family) {
    expect(details.members.spouse).toEqual({ age: 36, dob: null });
    expect(details.members.children).toEqual([{ age: null, dob: '2020-01-02' }]);
    expect(details.health.selected_conditions).toEqual(['Asthma']);
    expect(details.health.applies_to_members).toEqual(['Main']);
    expect(details.medical_aid_history).toMatchObject({
      current_scheme: 'Bonitas',
      current_tenure_band: '3+ years',
      time_without_sa_medical_aid: null,
      lpj_time_off_since_35: '0 months (never off since 35)',
    });
  } else {
    expect(details.members).not.toHaveProperty('spouse');
    expect(details.members).not.toHaveProperty('children');
    expect(details.medical_aid_history).toMatchObject({
      current_scheme: null,
      current_plan: null,
      time_without_sa_medical_aid: 'Never had a South African medical aid',
      lpj_time_off_since_35: null,
    });
  }
  expect(medical.loadDraft()).toBeNull();
});
