import type { ComponentProps } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { act, fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import { clientPolicyKeys } from '@/utils/queryKeys';
import { PolicyFormDialog } from '../PolicyFormDialog';
import type { ProductField } from '../policyFormModel';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('@/utils/funds/fundsApi', () => ({ fundsApi: { list: vi.fn() } }));
vi.mock('../useFundLookup', () => ({ useFundLookup: () => ({ active: [], truncated: false }) }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), loading: vi.fn(() => 'saving'), error: vi.fn() },
}));
vi.mock('../PolicyDocumentUpload', () => ({
  PolicyDocumentUpload: ({
    onApplyExtractedData: apply,
  }: {
    onApplyExtractedData: (data: Record<string, unknown>) => void;
  }) => (
    <>
      <button onClick={() => apply({ value: '', payment: null })}>Apply blanks</button>
      <button onClick={() => apply({ value: 1000, payment: 100, reference: ' ' })}>
        Apply statement
      </button>
    </>
  ),
}));

const onSave = vi.fn();
const onClose = vi.fn();
const stored = { id: 'p1', providerId: 'p', providerName: 'Example', createdAt: '2020-05-01' };
const provider = { id: 'direct', name: 'Direct', category_ids: ['risk_planning'] };
const scroll = HTMLElement.prototype.scrollIntoView;
const field = (id: string, type: string, keyId?: string): ProductField => ({
  id,
  name: id,
  type,
  keyId,
  required: false,
});
function configure(schema: unknown, providers: unknown[] = [provider]) {
  api.get.mockImplementation(async (path: string) =>
    path === '/product-management/providers' ? { providers } : schema,
  );
}
type Policy = ComponentProps<typeof PolicyFormDialog>['editingPolicy'];
function openForm(categorySubtabId = 'risk-planning', editingPolicy?: Policy, isOpen = true) {
  const props = { categorySubtabId, editingPolicy, onSave, onClose, isOpen };
  return renderWithQueryClient(
    <PolicyFormDialog {...props} clientId="client" categoryName="Cover" />,
    { wrapper: DataRouter },
  );
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
beforeEach(() => {
  vi.clearAllMocks();
  api.post.mockResolvedValue({});
  api.put.mockResolvedValue({});
});
afterEach(() => {
  HTMLElement.prototype.scrollIntoView = scroll;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each([
  ['retirement', 'Pre-Retirement', 'retirement_pre'],
  ['retirement', 'Post-Retirement (Living Annuity)', 'retirement_post'],
  ['retirement', 'Post-Retirement (Fixed Annuity)', 'retirement_post_fixed'],
  ['investments', 'Voluntary', 'investments_voluntary'],
  ['investments', 'Guaranteed', 'investments_guaranteed'],
  ['employee-benefits', 'Risk Benefits', 'employee_benefits_risk'],
  ['employee-benefits', 'Retirement Funds', 'employee_benefits_retirement'],
])('offers the correct providers for %s / %s', async (tab, label, category) => {
  configure(
    [],
    [
      { ...provider, category_ids: [category], description: 'Available' },
      {
        id: 'parent',
        name: 'Group',
        categoryIds: ['retirement_planning', 'investments', 'employee_benefits'],
      },
      { id: 'unlinked', name: 'Unlinked' },
    ],
  );
  openForm(tab);
  fireEvent.click(await screen.findByText(label));
  expect(await screen.findByText('Available')).toBeTruthy();
  expect(api.get).toHaveBeenCalledWith('/integrations/schemas?categoryId=' + category);
  expect(Boolean(screen.queryByText('Group'))).toBe(tab === 'employee-benefits');
  expect(screen.queryByText('Unlinked')).toBeNull();
});

it('waits until opened before loading providers and schemas', () => {
  openForm('risk-planning', undefined, false);
  expect(api.get).not.toHaveBeenCalled();
  expect(screen.queryByTestId('policy-form-page')).toBeNull();
});

it("keeps a policy's own fields when the answer for its general category comes last", async () => {
  // Opening the form asks for the heading (Retirement Planning) first and for
  // the policy's product right after. The slower answer used to win.
  const general = Promise.withResolvers<unknown>();
  api.get.mockImplementation(async (path: string) => {
    if (path === '/product-management/providers') return { providers: [provider] };
    return path.endsWith('=retirement_planning')
      ? general.promise
      : [field('own_value', 'currency')];
  });
  openForm('retirement', { ...stored, categoryId: 'retirement_pre', data: {} });
  await screen.findByLabelText(/own_value/);
  await act(async () => general.resolve([field('general_value', 'currency')]));
  expect(screen.getByLabelText(/own_value/)).toBeTruthy();
  expect(screen.queryByLabelText(/general_value/)).toBeNull();
});

it('offers the products again when it was closed before the fields arrived', async () => {
  api.get.mockReturnValue(new Promise(() => {}));
  const props = { categorySubtabId: 'retirement', onSave, onClose, clientId: 'client' };
  const { rerender } = openForm('retirement', { ...stored, categoryId: 'retirement_pre' });
  expect(screen.queryByText('Pre-Retirement')).toBeNull();
  rerender(<PolicyFormDialog {...props} categoryName="Cover" isOpen={false} />);
  rerender(<PolicyFormDialog {...props} categoryName="Cover" isOpen />);
  expect(await screen.findByText('Pre-Retirement')).toBeTruthy();
});

it('allows changing providers and keeps save unavailable without a schema', async () => {
  configure(null, [
    provider,
    { ...provider, id: 'other', name: 'Other', logoUrl: 'data:image/png;base64,AA==' },
  ]);
  openForm();
  fireEvent.click(await screen.findByText('Direct'));
  await screen.findByText('Provider: Direct');
  click('Change');
  fireEvent.click(await screen.findByText('Other'));
  expect(await screen.findByText('Provider: Other')).toBeTruthy();
  expect(screen.getByAltText('Other')).toBeTruthy();
  expect(screen.getByText(/No product structure/)).toBeTruthy();
  expect(screen.queryByText('Save policy')).toBeNull();
  click('Back');
  await screen.findByText('Direct');
  click('Cancel');
  expect(onClose).toHaveBeenCalledOnce();
  expect(api.post).not.toHaveBeenCalled();
});

it('validates all configured types, clears errors on edit and saves only after validation', async () => {
  const types = {
    reference: 'text',
    term: 'number',
    premium: 'currency',
    rate: 'percentage',
    start: 'date_inception',
    active: 'boolean',
    frequency: 'dropdown',
    notes: 'long_text',
    schedule: 'file_upload',
    legacy: 'old_code',
  };
  const fields = Object.entries(types).map(([id, type]) => ({
    ...field(id, type),
    required: true,
    options: ['Monthly', 'Annual'],
  }));
  configure({ fields });
  const { queryClient } = openForm();
  const active = clientPolicyKeys.list('client', false);
  const archived = clientPolicyKeys.list('client', true);
  const other = clientPolicyKeys.list('other', false);
  for (const key of [active, archived, other]) queryClient.setQueryData(key, []);
  fireEvent.click(await screen.findByText('Direct'));
  await screen.findByLabelText(/reference/);
  click('Save policy');
  expect(toast.error).toHaveBeenCalledWith('Please fill in all required fields');
  expect(api.post).not.toHaveBeenCalled();
  for (const key of Object.keys(types).filter((key) => key !== 'active')) {
    expect(screen.getByText(key + ' is required')).toBeTruthy();
  }
  const inputs = {
    reference: 'ABC',
    term: '24',
    premium: '1234.5',
    rate: '6.25',
    start: '2026-07-01',
    notes: 'Reviewed',
    legacy: 'L1',
  };
  for (const [id, value] of Object.entries(inputs)) change(new RegExp(id), value);
  expect(screen.queryByText('reference is required')).toBeNull();
  fireEvent.click(screen.getByRole('switch'));
  HTMLElement.prototype.scrollIntoView = vi.fn();
  // Its label pointed at an id that nothing had.
  fireEvent.keyDown(screen.getByRole('combobox', { name: /frequency/ }), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: 'Annual' }), { key: 'Enter' });
  const schedule = screen.getByLabelText(/schedule/);
  fireEvent.change(schedule, { target: { files: [] } });
  expect(screen.getByText('schedule is required')).toBeTruthy();
  fireEvent.change(schedule, { target: { files: [new File(['sample'], 'terms.pdf')] } });
  expect(screen.queryByText(/is required$/)).toBeNull();
  const save = Promise.withResolvers<void>();
  api.post.mockReturnValueOnce(save.promise);
  click('Save policy');
  expect(screen.getByRole('button', { name: 'Saving' }).hasAttribute('disabled')).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
  expect(api.post).toHaveBeenCalledWith(
    '/integrations/policies',
    expect.objectContaining({
      id: expect.stringMatching(/^policy_/),
      categoryId: 'risk_planning',
      providerId: 'direct',
      clientId: 'client',
      data: { ...inputs, active: true, frequency: 'Annual', schedule: 'terms.pdf' },
    }),
  );
  save.resolve();
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(onClose).toHaveBeenCalledOnce();
  for (const key of [active, archived])
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(other)?.isInvalidated).toBe(false);
});

it('keeps the original policy and typed changes available after a failed update', async () => {
  configure([field('reference', 'text'), field('active', 'boolean')]);
  const error = new Error('Update unavailable');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  api.put.mockRejectedValueOnce(error);
  openForm('risk-planning', {
    ...stored,
    data: { reference: 'Old', active: 'true', retained: 'notes' },
  });
  await screen.findByDisplayValue('Old');
  const toggle = screen.getByRole('switch');
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(toggle);
  change('reference', 'Revised');
  click('Update policy');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(error.message, { id: 'saving' }));
  expect(screen.getByDisplayValue('Revised')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  expect(onSave).not.toHaveBeenCalled();
  click('Update policy');
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(api.put).toHaveBeenLastCalledWith(
    '/integrations/policies',
    expect.objectContaining({
      ...stored,
      data: { reference: 'Revised', active: false, retained: 'notes' },
      changedFields: ['reference', 'active'],
    }),
  );
  expect(api.post).not.toHaveBeenCalled();
});

it('asks before it is left with something changed, and keeps that for whoever stays', async () => {
  configure([field('reference', 'text')]);
  openForm('risk-planning', { ...stored, data: { reference: 'Old' } });
  await screen.findByDisplayValue('Old');
  click('Cancel');
  expect(onClose).toHaveBeenCalledOnce();

  change('reference', 'Revised');
  click('Cancel');
  expect(screen.getByRole('alertdialog').textContent).toContain('This policy is not saved yet.');
  expect(onClose).toHaveBeenCalledOnce();
  click('Stay on Page');
  expect(screen.getByDisplayValue('Revised')).toBeTruthy();

  click('Update policy');
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('recalculates a migrated investment on its premium anniversary using only populated statement fields', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-01-10'));
  configure([
    field('reference', 'text'),
    field('value', 'currency', 'invest_current_value'),
    field('payment', 'currency', 'invest_monthly_contribution'),
    field('growth', 'percentage', 'invest_assumptions_growth'),
    field('escalation', 'percentage', 'invest_assumptions_escalation'),
    field('inception', 'date', 'invest_date_of_inception'),
    field('end', 'date_maturity', 'invest_maturity_date'),
    field('estimate', 'currency', 'invest_maturity_value'),
  ]);
  openForm('investments', {
    ...stored,
    categoryId: 'investments',
    extractionHistory: [],
    lockedFields: [],
    data: {
      reference: 'Retain',
      inv_3: 800,
      inv_6: 50,
      growth: 0,
      escalation: 10,
      inception: '2025-02-15',
      end: '2027-01-10',
    },
  });
  fireEvent.click(await screen.findByText('Voluntary'));
  await screen.findByDisplayValue('800');
  click('Apply blanks');
  expect(screen.getByText('Update policy')).toBeTruthy();
  click('Apply statement');
  // Two payments of 100 until the anniversary, then ten of 110, plus the balance.
  expect(screen.getByDisplayValue('2,300')).toBeTruthy();
  expect(screen.getByDisplayValue('Retain')).toBeTruthy();
  click('Recalculate & update policy');
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(api.put.mock.calls[0][1]).toMatchObject({
    id: stored.id,
    categoryId: 'investments_voluntary',
    data: { estimate: 2300, value: 1000, payment: 100, reference: 'Retain' },
  });
});

it('recalculates retirement from the legacy fund value using default growth without contributions', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-01-10'));
  configure([
    field('fund', 'currency', 'retirement_fund_value'),
    field('end', 'date_maturity', 'retirement_maturity_date'),
    field('estimate', 'currency', 'retirement_estimated_maturity_value'),
  ]);
  openForm('retirement', {
    ...stored,
    categoryId: 'retirement_pre',
    data: { fund: 1000, end: '2027-01-10', estimate: 850 },
  });
  await screen.findByDisplayValue('850');
  click('Recalculate');
  expect(screen.getByDisplayValue('1,100')).toBeTruthy();
  click('Update policy');
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(api.put.mock.calls[0][1].data.estimate).toBe(1100);
});

it('normalizes beneficiary shares and fund valuations and drops unfinished blank rows', async () => {
  configure([
    { ...field('beneficiaries', 'beneficiary_table'), settings: { idNumber: true } },
    { ...field('funds', 'fund_table'), settings: { units: true } },
  ]);
  openForm('risk-planning', stored);
  fireEvent.click(await screen.findByText('Add beneficiary'));
  change('Beneficiary 1 name', 'Alex Example');
  change('Beneficiary 1 ID number', 'Sample ID');
  change('Beneficiary 1 share', '100');
  click('Add beneficiary');
  click('Add fund');
  change('Fund 1 units', '20');
  change('Fund 1 unit price', '12.50');
  click('Add fund');
  click('Update policy');
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(api.put.mock.calls[0][1].data).toMatchObject({
    beneficiaries: [{ name: 'Alex Example', idNumber: 'Sample ID', share: 100 }],
    funds: { holdings: [{ units: 20, unitPrice: 12.5, value: 250 }] },
  });
});
