import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EstatePlanningQuoteWizard } from '../EstatePlanningQuoteWizard';
import { TaxPlanningQuoteWizard } from '../TaxPlanningQuoteWizard';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/utils/supabase/info', () => ({ projectId: 'test-project', publicAnonKey: 'test-key' }));

const send = vi.fn();
const applicant = {
  firstName: ' Sam ',
  lastName: ' Example ',
  email: ' sam@example.test ',
  phone: ' 0000000000 ',
  onSuccess: vi.fn(),
};
const estateKey = 'nw_estate_planning_quote_draft';
const taxKey = 'nw_tax_planning_quote_draft';
const submit = 'Submit Quote Request';

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal(
    'fetch',
    send.mockImplementation(async () => Response.json({ success: true })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.removeItem(estateKey);
  sessionStorage.removeItem(taxKey);
});

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));

function answer(question: RegExp, name: string) {
  const choices = screen.getByText(question).nextElementSibling as HTMLElement;
  fireEvent.click(within(choices).getByRole('button', { name }));
}

function edit(section: string) {
  const header = screen.getByRole('heading', { name: section }).parentElement!;
  fireEvent.click(within(header).getByRole('button', { name: 'Edit' }));
}

function checkRow(label: string, value: string) {
  expect(screen.getByText(label).nextElementSibling?.textContent).toBe(value);
}

async function submitRequest() {
  click(submit);
  expect(button('Submitting').disabled).toBe(true);
  await waitFor(() => expect(applicant.onSuccess).toHaveBeenCalledOnce());
  const [url, request] = send.mock.calls[0];
  expect(url).toMatch(/\/quote-request\/submit$/);
  expect(request.method).toBe('POST');
  return JSON.parse(request.body);
}

const lastWill = /currently have a valid Last Will/;
const livingWill = /currently have a Living Will/;
const estateDraft = {
  currentStep: 4,
  selected_document: 'both',
  existing_docs: {
    has_valid_will: 'yes',
    replace_existing_will: 'no',
    has_living_will: 'yes',
    replace_existing_living_will: 'yes',
  },
  context: {
    marital_status: 'married',
    married_in_community: 'not_sure',
    has_minor_children: 'yes',
    has_trusts: 'no',
    has_offshore_assets: 'yes',
  },
};

describe('Estate planning quote', () => {
  it('requires both replacement decisions and marital details, then resumes the review on return', async () => {
    sessionStorage.setItem(taxKey, '{}');
    const view = render(<EstatePlanningQuoteWizard {...applicant} />);
    expect(button('Next').disabled).toBe(true);
    click(/^Both Last Will/);
    click('Next');
    answer(lastWill, 'Yes');
    answer(livingWill, 'Yes');
    answer(/replace your existing Living Will/, 'Yes');
    expect(button('Next').disabled).toBe(true);
    answer(/replace your existing Will/, 'No');
    click('Next');
    click('Married');
    answer(/minor children/, 'Yes');
    answer(/trusts in place/, 'No');
    answer(/significant offshore assets/, 'Yes');
    expect(button('Next').disabled).toBe(true);
    answer(/married in community of property/, 'Not sure');
    click('Next');
    view.unmount();
    render(<EstatePlanningQuoteWizard {...applicant} />);
    checkRow('Replace existing Will', 'No');
    checkRow('Replace existing Living Will', 'Yes');
    checkRow('Married in community of property', 'Not sure');

    const request = await submitRequest();
    expect(request).not.toHaveProperty('parentSubmissionId');
    expect(request).toMatchObject({
      productName: 'Estate Planning',
      service: 'estate-planning',
      stage: 'full',
      productDetails: {
        selected_document_id: 'both',
        existing_documents: {
          replace_existing_will_id: 'no',
          replace_existing_living_will_id: 'yes',
        },
        personal_context: {
          marital_status: 'Married',
          married_in_community_id: 'not_sure',
          has_minor_children: 'Yes',
          has_trusts: 'No',
          has_offshore_assets: 'Yes',
        },
      },
    });
    expect(sessionStorage.getItem(estateKey)).toBeNull();
    expect(sessionStorage.getItem(taxKey)).toBe('{}');
  });

  it('clears conditional answers after correcting existing documents and marital status', async () => {
    sessionStorage.setItem(estateKey, JSON.stringify(estateDraft));
    render(<EstatePlanningQuoteWizard {...applicant} />);
    edit('Existing Documents');
    answer(lastWill, 'No');
    answer(livingWill, 'Not sure');
    expect(screen.queryByText(/replace your existing/)).toBeNull();
    click('Next');
    click('Next');
    edit('Personal Context');
    click('Single');
    click('Next');
    expect(screen.queryByText(/in community of property/)).toBeNull();
    expect(screen.queryByText(/Replace existing/)).toBeNull();
    expect((await submitRequest()).productDetails).toMatchObject({
      existing_documents: {
        has_valid_will: 'No',
        has_living_will: 'Not sure',
        replace_existing_will_id: null,
        replace_existing_living_will_id: null,
      },
      personal_context: { marital_status_id: 'single', married_in_community_id: null },
    });
  });

  it('asks only about the selected will until the applicant requests advice', () => {
    render(<EstatePlanningQuoteWizard {...applicant} />);
    click(/^Living Will/);
    click('Next');
    expect(screen.queryByText(lastWill)).toBeNull();
    answer(livingWill, 'Yes');
    expect(button('Next').disabled).toBe(true);
    answer(/replace your existing Living Will/, 'No');
    expect(button('Next').disabled).toBe(false);
    click('Back');
    click(/^Not sure/);
    click('Next');
    expect(button('Next').disabled).toBe(true);
    answer(lastWill, 'Not sure');
    expect(button('Next').disabled).toBe(false);
  });

  it('removes excluded Last Will answers from a saved Living Will review', async () => {
    sessionStorage.setItem(
      estateKey,
      JSON.stringify({ ...estateDraft, selected_document: 'living_will' }),
    );
    render(<EstatePlanningQuoteWizard {...applicant} />);
    expect((await submitRequest()).productDetails.existing_documents).toMatchObject({
      has_valid_will_id: '',
      replace_existing_will_id: null,
      has_living_will_id: 'yes',
      replace_existing_living_will_id: 'yes',
    });
  });

  describe('changing from both documents to Last Will only at review', () => {
    let existingDocuments: Record<string, unknown>;

    beforeEach(async () => {
      sessionStorage.setItem(estateKey, JSON.stringify(estateDraft));
      render(<EstatePlanningQuoteWizard {...applicant} />);
      edit('Estate Planning Documents');
      click(/^Last Will/);
      click('Next');
      click('Next');
      click('Next');
      expect(screen.queryByText('Has Living Will')).toBeNull();
      const request = await submitRequest();
      expect(request.productDetails.selected_document_id).toBe('last_will');
      existingDocuments = request.productDetails.existing_documents;
      expect(existingDocuments.has_valid_will_id).toBe('yes');
    });

    it('leaves the Living Will fields unset in the request', () => {
      expect(existingDocuments).toMatchObject({
        has_living_will_id: '',
        replace_existing_living_will_id: null,
      });
    });
  });
});

const taxDraft = {
  currentStep: 4,
  selected_types: ['itr12'],
  taxpayer_context: {
    taxpayer_type: 'individual',
    sars_registered: 'yes',
    submission_status: 'new',
    tax_years: 'current',
  },
  financial_scope: {
    turnover_band: 'under_500k',
    has_foreign_income: 'yes',
    under_sars_audit: 'no',
    has_penalties: 'not_sure',
  },
};

describe('Tax planning quote', () => {
  it('makes adviser assistance exclusive while allowing multiple specific returns', () => {
    render(<TaxPlanningQuoteWizard {...applicant} />);
    const types = () => JSON.parse(sessionStorage.getItem(taxKey)!).selected_types;
    click(/^Individual Income Tax/);
    click(/^Provisional Tax/);
    expect(types()).toEqual(['itr12', 'irp6']);
    click(/^Not Sure/);
    expect(types()).toEqual(['not_sure']);
    click(/^Not Sure/);
    expect(button('Next').disabled).toBe(true);
    click(/^Not Sure/);
    click(/^Capital Gains/);
    expect(types()).toEqual(['cgt']);
    click(/^Capital Gains/);
    expect(button('Next').disabled).toBe(true);
  });

  it('submits the edited tax scope against the original contact submission', async () => {
    render(<TaxPlanningQuoteWizard {...applicant} parentSubmissionId="parent-1" />);
    click(/^Individual Income Tax/);
    click(/^Provisional Tax/);
    click('Next');
    click('Individual');
    answer(/registered with SARS/, 'Yes');
    click('Outstanding returns');
    expect(button('Next').disabled).toBe(true);
    click('Multiple outstanding years');
    click('Next');
    click('Under R500,000');
    answer(/foreign income/, 'Yes');
    answer(/under SARS audit/, 'No');
    expect(button('Next').disabled).toBe(true);
    answer(/penalties or interest/, 'Not sure');
    click('Next');
    checkRow('Tax year(s)', 'Multiple outstanding years');
    checkRow('Penalties or interest raised', 'Not sure');
    edit('Financial Scope');
    click('R1m – R5m');
    click('Back');
    click('Sole Proprietor');
    click('Next');
    click('Next');
    checkRow('Taxpayer type', 'Sole Proprietor');
    checkRow('Annual turnover / income', 'R1m – R5m');
    expect(await submitRequest()).toMatchObject({
      firstName: 'Sam',
      lastName: 'Example',
      email: 'sam@example.test',
      phone: '0000000000',
      service: 'tax-planning',
      parentSubmissionId: 'parent-1',
      productDetails: {
        selected_types: ['Individual Income Tax Return (ITR12)', 'Provisional Tax (IRP6)'],
        selected_type_ids: ['itr12', 'irp6'],
        taxpayer_context: {
          taxpayer_type_id: 'sole_proprietor',
          sars_registered: 'Yes',
          submission_status_id: 'outstanding',
          tax_years_id: 'multiple',
        },
        financial_scope: {
          turnover_band_id: '1m_5m',
          has_foreign_income: 'Yes',
          under_sars_audit: 'No',
          has_penalties_id: 'not_sure',
        },
      },
    });
  });
});

describe.each([
  { key: estateKey, Wizard: EstatePlanningQuoteWizard, draft: estateDraft },
  { key: taxKey, Wizard: TaxPlanningQuoteWizard, draft: taxDraft },
])('$key', ({ key, Wizard, draft }) => {
  it('starts over safely if the stored draft is unreadable', () => {
    sessionStorage.setItem(key, '{');
    render(<Wizard {...applicant} />);
    expect(button('Back').disabled).toBe(true);
    expect(button('Next').disabled).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it('preserves the review after API and network failures until a successful retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sessionStorage.setItem(key, JSON.stringify(draft));
    render(<Wizard {...applicant} />);
    send
      .mockResolvedValueOnce(Response.json({ error: 'Quote unavailable' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({}, { status: 500 }))
      .mockRejectedValueOnce(new Error('offline'));
    for (const message of [
      'Quote unavailable',
      'Something went wrong. Please try again.',
      'Unable to submit your request. Please check your connection and try again.',
    ]) {
      click(submit);
      await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith(message));
      expect(button(submit).disabled).toBe(false);
      expect(JSON.parse(sessionStorage.getItem(key)!)).toEqual(draft);
      expect(applicant.onSuccess).not.toHaveBeenCalled();
    }
    click(submit);
    await waitFor(() => expect(applicant.onSuccess).toHaveBeenCalledOnce());
    expect(toast.success).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(key)).toBeNull();
  });
});
