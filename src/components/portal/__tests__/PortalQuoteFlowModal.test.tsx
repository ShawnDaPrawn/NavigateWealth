import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { toast } from 'sonner';
import type { QuoteServiceId } from '../../pages/quote/types';
import { PortalQuoteFlowModal } from '../PortalQuoteFlowModal';

vi.mock('@/utils/supabase/info', () => ({ projectId: 'test-project', publicAnonKey: 'test-anon' }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const user = { firstName: 'Alex', lastName: 'Lee', email: 'alex@example.com' };
const onClose = vi.fn();
const submit = vi.fn<typeof fetch>();
const draftKey = 'nw_investment_quote_draft';

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', submit);
});

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function modal(overrides: Partial<React.ComponentProps<typeof PortalQuoteFlowModal>> = {}) {
  return (
    <MemoryRouter>
      <PortalQuoteFlowModal
        isOpen
        serviceId="investment-management"
        user={user}
        onClose={onClose}
        {...overrides}
      />
    </MemoryRouter>
  );
}

function change(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function button(name: string | RegExp) {
  return screen.getByRole('button', { name });
}

function completeObjectiveAndIncome() {
  fireEvent.click(button('Education funding'));
  fireEvent.click(button('10+ years'));
  expect(button('Next')).toHaveProperty('disabled', true);
  fireEvent.click(button('Balanced'));
  fireEvent.click(button('Next'));

  change(screen.getByPlaceholderText('45,000'), '58000');
  expect(button('Next')).toHaveProperty('disabled', true);
  change(screen.getByPlaceholderText('32,000'), '40000');
  fireEvent.click(button('No'));
  fireEvent.click(button('Next'));
}

describe('PortalQuoteFlowModal', () => {
  it.each<[QuoteServiceId, string]>([
    ['medical-aid', 'Who needs cover?'],
    ['retirement-planning', 'What retirement product are you looking for?'],
    ['employee-benefits', 'Tell us about your business'],
    ['estate-planning', 'What estate planning assistance do you need?'],
    ['tax-planning', 'What tax submission do you need help with?'],
  ])('opens the %s questions after contact confirmation', (serviceId, question) => {
    render(modal({ serviceId }));
    expect(screen.queryByText(question)).toBeNull();
    change(screen.getByLabelText('Contact number'), '082 000 0000');
    expect(screen.getByRole('heading', { name: question })).toBeTruthy();
    expect(submit).not.toHaveBeenCalled();
  });

  it('says beside a field what is wrong with it, once the client has left it', () => {
    render(modal());
    const phone = screen.getByLabelText('Contact number');
    change(phone, '082 345');
    expect(screen.queryByText('Enter a valid phone number')).toBeNull();
    fireEvent.blur(phone);
    expect(screen.getByText('Enter a valid phone number').id).toBe(
      phone.getAttribute('aria-describedby'),
    );
    expect(phone.getAttribute('aria-invalid')).toBe('true');
    change(phone, '082 345 6789');
    expect(screen.queryByText('Enter a valid phone number')).toBeNull();
    const email = screen.getByLabelText('Email address');
    change(email, 'alex@example');
    fireEvent.blur(email);
    expect(screen.getByText('Enter a valid email address')).toBeTruthy();
  });

  it('prefills the profile and requires all four contact fields before showing a wizard', () => {
    const { rerender } = render(modal({ serviceId: null }));
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(modal());
    expect(screen.getByLabelText('First name')).toHaveProperty('value', user.firstName);
    expect(screen.getByLabelText('Surname')).toHaveProperty('value', user.lastName);
    expect(screen.getByLabelText('Email address')).toHaveProperty('value', user.email);
    for (const unusable of ['   ', '082', 'after five']) {
      change(screen.getByLabelText('Contact number'), unusable);
      expect(screen.getByText('Confirm your details to begin')).toBeTruthy();
    }
    change(screen.getByLabelText('Contact number'), '082 000 0000');
    for (const label of ['First name', 'Surname', 'Email address']) {
      const field = screen.getByLabelText<HTMLInputElement>(label);
      const value = field.value;
      change(field, '  ');
      expect(screen.queryByText('What would you like to invest in?')).toBeNull();
      change(field, value);
      expect(screen.getByText('What would you like to invest in?')).toBeTruthy();
    }
    expect(submit).not.toHaveBeenCalled();
  });

  it('clears contact edits when switching client or service and exits the risk wizard through the portal', () => {
    const { rerender } = render(modal());
    change(screen.getByLabelText('Contact number'), '082 000 0000');
    const nextClient = { firstName: 'Sam', lastName: 'Jones', email: 'sam@example.com' };
    rerender(modal({ user: nextClient }));
    expect(screen.getByLabelText('Email address')).toHaveProperty('value', nextClient.email);
    expect(screen.getByLabelText('Contact number')).toHaveProperty('value', '');

    change(screen.getByLabelText('First name'), 'Edited');
    change(screen.getByLabelText('Contact number'), '082 000 0001');
    rerender(modal({ user: nextClient, serviceId: 'risk-management' }));
    expect(screen.getByLabelText('First name')).toHaveProperty('value', nextClient.firstName);
    expect(screen.getByLabelText('Contact number')).toHaveProperty('value', '');
    change(screen.getByLabelText('Contact number'), '082 000 0002');
    expect(screen.getByText('What cover do you want to quote?')).toBeTruthy();
    fireEvent.click(button('Back'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
  });

  it('submits both contributions with the edited contact, then starts fresh on reopening', async () => {
    const pending = Promise.withResolvers<Response>();
    submit.mockReturnValueOnce(pending.promise);
    const { rerender } = render(modal());
    change(screen.getByLabelText('Contact number'), ' 082 000 0000 ');
    expect(button('Next')).toHaveProperty('disabled', true);
    fireEvent.click(button(/^Unit Trust/));
    fireEvent.click(button('Next'));
    fireEvent.click(button('Both'));
    change(screen.getByPlaceholderText('50,000'), '12500.50');
    expect(button('Next')).toHaveProperty('disabled', true);
    change(screen.getByPlaceholderText('2,000'), '1250');
    fireEvent.click(button('Next'));
    completeObjectiveAndIncome();
    expect(screen.getByText(/Lump sum: R 12,500.50/)).toBeTruthy();
    change(screen.getByLabelText('Email address'), 'updated@example.com');

    fireEvent.click(button('Submit Quote Request'));
    expect(button(/Submitting/)).toHaveProperty('disabled', true);
    expect(submit).toHaveBeenCalledOnce();
    const [url, init] = submit.mock.calls[0];
    expect(url).toBe(
      'https://test-project.supabase.co/functions/v1/make-server-91ed8379/quote-request/submit',
    );
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      ...user,
      email: 'updated@example.com',
      phone: '082 000 0000',
      productName: 'Investment Management',
      service: 'investment-management',
      stage: 'full',
      productDetails: {
        vertical: 'Investment',
        phase: 2,
        selected_types: ['Unit Trust'],
        contributions: {
          unit_trust: {
            contribution_type: 'Both',
            adviser_assist: false,
            lump_sum: { amount: 12500.5 },
            monthly: { amount_per_month: 1250 },
          },
        },
        objective: {
          primary_objective: 'Education funding',
          time_horizon: '10+ years',
          risk_comfort: 'Balanced',
        },
        financial_snapshot: {
          income_gross_monthly: 58000,
          income_net_monthly: 40000,
          existing_investments: null,
          has_retirement_annuity: false,
          tax_bracket: null,
        },
        metadata: {
          source: 'NavigateWealthApp',
          submitted_at: expect.any(String),
          status: 'submitted',
        },
      },
    });
    expect(sessionStorage.getItem(draftKey)).not.toBeNull();
    pending.resolve(Response.json({ success: true }));
    await screen.findByText('Quote request received');
    expect(sessionStorage.getItem(draftKey)).toBeNull();
    fireEvent.click(button('Close'));
    expect(onClose).toHaveBeenCalledOnce();
    rerender(modal({ isOpen: false }));
    rerender(modal());
    expect(screen.queryByText('Quote request received')).toBeNull();
    expect(screen.getByLabelText('Contact number')).toHaveProperty('value', '');
    expect(screen.getByLabelText('Email address')).toHaveProperty('value', user.email);
  });

  it('retains the review and draft on a failed request and retries with adviser assistance', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    submit
      .mockResolvedValueOnce(Response.json({ error: 'Try later' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ success: true }));
    render(modal());
    change(screen.getByLabelText('Contact number'), '082 000 0000');
    fireEvent.click(button(/^Not sure/));
    fireEvent.click(button('Next'));
    expect(screen.getByText(/No contribution details required/)).toBeTruthy();
    fireEvent.click(button('Next'));
    completeObjectiveAndIncome();
    const draft = sessionStorage.getItem(draftKey);
    expect(draft).not.toBeNull();
    fireEvent.click(button('Submit Quote Request'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Try later'));
    expect(sessionStorage.getItem(draftKey)).toBe(draft);
    expect(screen.queryByText('Quote request received')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Submit Quote Request' }));
    await screen.findByText('Quote request received');
    expect(submit).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(submit.mock.calls[1][1]?.body)).productDetails).toMatchObject({
      selected_types: ['Not sure — require adviser assistance'],
      contributions: {},
    });
    expect(sessionStorage.getItem(draftKey)).toBeNull();
  });
});
