import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { toast } from 'sonner';
import { PolicyCategoryTab } from '../PolicyCategoryTab';

// Use the real schema loading, policy tables, row actions and confirmation dialogs.
const { api, invalidate } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  invalidate: vi.fn(),
}));
vi.mock('@/utils/api', () => ({ api }));
vi.mock('@/shared/api/clientPolicies', () => ({ invalidateClientPolicies: invalidate }));
vi.mock('sonner', () => ({ toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn() } }));
vi.mock('../PolicyDocumentViewer', () => ({ PolicyDocumentViewer: () => null }));
vi.mock('../fna-config', () => ({ getFNAConfig: () => null, hasFNASupport: () => false }));
vi.mock('../../modules/fna', () => ({ useFNAManagement: () => ({}) }));
vi.mock('../../modules/investment-ina', () => ({}));
vi.mock('../../modules/risk-planning-fna', () => ({}));
vi.mock('../../modules/estate-planning-fna', () => ({}));
vi.mock('../../modules/tax-planning-fna', () => ({}));
vi.mock('@/shared/fna-intake/hooks/useFnaBatchStatus', () => ({
  useInvalidateFnaBatchStatus: () => vi.fn(),
}));
vi.mock('../PolicyFormDialog', () => ({
  PolicyFormDialog: ({
    editingPolicy,
    openAssumptions,
    onClose,
  }: {
    editingPolicy: { id: string } | null;
    openAssumptions: boolean;
    onClose: () => void;
  }) => (
    <button onClick={onClose}>
      {openAssumptions ? 'Project ' + editingPolicy?.id : 'Create policy'}
    </button>
  ),
}));

const pre = {
  id: 'pre',
  categoryId: 'retirement_pre',
  providerId: 'alpha',
  providerName: 'Alpha Fund',
  data: { balance: 125000, growth: 0 },
};
const legacy = {
  ...pre,
  id: 'legacy',
  categoryId: 'retirement_planning',
  providerName: 'Legacy Fund',
  data: { balance: '75000', growth: 8 },
};
const post = {
  ...pre,
  id: 'post',
  categoryId: 'retirement_post',
  providerName: 'Living Fund',
  data: { income: 4500 },
};
const archived = { ...pre, id: 'closed', providerName: 'Former Fund', archived: true };
const endpoint =
  '/integrations/policies?clientId=client-1&categoryId=retirement_planning&includeArchived=';
const schemas = '/integrations/schemas?categoryId=';
const totals = 'R' + (200000).toLocaleString();

function renderTab() {
  return renderWithQueryClient(
    <MemoryRouter>
      <PolicyCategoryTab
        clientId="client-1"
        categorySubtabId="retirement"
        categoryName="Retirement"
        icon={() => null}
        iconColor=""
        description="Retirement policies"
      />
    </MemoryRouter>,
  );
}
function button(name: string | RegExp) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}
async function chooseAction(name: RegExp, index = 0) {
  fireEvent.pointerDown(screen.getAllByRole('button', { name: 'More policy actions' })[index], {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}

beforeEach(() => {
  vi.resetAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  api.get.mockImplementation(async (path: string) => {
    if (path === endpoint + 'false') return { policies: [pre, legacy, post] };
    if (path === endpoint + 'true') return { policies: [archived] };
    if (path === schemas + 'retirement_pre')
      return {
        fields: [
          { id: 'balance', type: 'currency', name: 'Capital balance' },
          { id: 'growth', type: 'percentage', name: 'Growth' },
        ],
      };
    if (path === schemas + 'retirement_post')
      return [{ id: 'income', type: 'currency', name: 'Income' }];
    if (path.startsWith(schemas)) return [];
    throw new Error('Unexpected request ' + path);
  });
});
afterEach(() => vi.restoreAllMocks());

describe('retirement policy management', () => {
  it('totals current and legacy capital together without adding post-retirement income or growth', async () => {
    renderTab();
    await screen.findByText(totals);
    expect(screen.getAllByText('0%').length).toBeGreaterThan(0);
    const totalRow = screen.getByText(totals).closest('tr')!;
    within(totalRow).getByText('Total');
    expect(totalRow.textContent).not.toContain('%');
    expect(screen.getAllByText('R' + (4500).toLocaleString()).length).toBeGreaterThan(0);
    expect(api.get).toHaveBeenCalledWith(schemas + 'retirement_post_fixed');
  });

  it('distinguishes a failed policy read from an empty portfolio and retries for the same client', async () => {
    api.get.mockRejectedValueOnce(new Error('Policies unavailable'));
    renderTab();
    await screen.findByText("Couldn't load policies");
    expect(screen.queryByText('No policies added')).toBeNull();
    fireEvent.click(button('Try again'));
    await screen.findByText(totals);
    expect(api.get.mock.calls.filter(([path]) => path === endpoint + 'false')).toHaveLength(2);
  });

  it('opens assumptions for the chosen policy without carrying it into a new policy', async () => {
    renderTab();
    await screen.findByText(totals);
    fireEvent.click(button('Assumptions'));
    const picker = await screen.findByRole('dialog');
    fireEvent.click(within(picker).getByRole('button', { name: /Living Fund/ }));
    fireEvent.click(button('Project post'));
    fireEvent.click(button('Add policy'));
    button('Create policy');
  });

  it('queues only the selected provider policy and keeps the existing figures until review', async () => {
    api.post.mockRejectedValueOnce(new Error('Provider offline')).mockResolvedValueOnce({});
    renderTab();
    await screen.findByText(totals);
    await chooseAction(/Refresh from provider/);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Provider offline', expect.anything()),
    );
    await chooseAction(/Refresh from provider/);
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(api.post).toHaveBeenLastCalledWith('/integrations/portal-jobs', {
      providerId: 'alpha',
      categoryId: 'retirement_pre',
      runMode: 'run',
      policyIds: ['pre'],
    });
    screen.getByText(totals);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('disables projections for archived policies and refreshes the client after reinstatement', async () => {
    const { queryClient } = renderTab();
    await screen.findByText(totals);
    fireEvent.click(button('Archived'));
    await screen.findByText('Former Fund');
    expect(screen.queryByText(totals)).toBeNull();
    expect(button('Assumptions').disabled).toBe(true);
    await chooseAction(/Reinstate/);
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(queryClient, 'client-1'));
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/integrations/policies/reinstate', {
      id: 'closed',
      clientId: 'client-1',
    });
    expect(api.get.mock.calls.filter(([path]) => path === endpoint + 'true')).toHaveLength(2);
  });

  it('asks for a reason for each policy it archives, not the last one again', async () => {
    api.post.mockResolvedValue({});
    renderTab();
    await screen.findByText(totals);
    await chooseAction(/Archive/, 0);
    fireEvent.keyDown(await screen.findByRole('combobox'), { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Lapsed' }), { key: 'Enter' });
    fireEvent.click(button('Archive Policy'));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledExactlyOnceWith('/integrations/policies/archive', {
        id: 'pre',
        clientId: 'client-1',
        reason: 'Lapsed',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await screen.findByText(totals);
    await chooseAction(/Archive/, 1);
    expect((await screen.findByRole('combobox')).textContent).toBe('Select a reason');
    expect(button('Archive Policy').disabled).toBe(true);
  });

  it('keeps the archive reason when archiving failed, so it can be tried again', async () => {
    api.post.mockRejectedValueOnce(new Error('The policy changed. Try again.'));
    renderTab();
    await screen.findByText(totals);
    await chooseAction(/Archive/, 0);
    fireEvent.keyDown(await screen.findByRole('combobox'), { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Other' }), { key: 'Enter' });
    expect(button('Archive Policy').disabled).toBe(true);
    fireEvent.change(await screen.findByPlaceholderText(/specific reason/), {
      target: { value: 'Moved to another adviser' },
    });
    fireEvent.click(button('Archive Policy'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The policy changed. Try again.', expect.anything()),
    );
    fireEvent.click(button('Archive Policy'));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(api.post.mock.calls[1]![1].reason).toBe('Moved to another adviser');
  });

  it('shows the active policies when the archived ones arrive after switching back', async () => {
    const answer = api.get.getMockImplementation()!;
    let arrive = () => {};
    api.get.mockImplementation((path: string) =>
      path === endpoint + 'true'
        ? new Promise((resolve) => (arrive = () => resolve({ policies: [archived] })))
        : answer(path),
    );
    renderTab();
    await screen.findByText(totals);
    fireEvent.click(button('Archived'));
    fireEvent.click(button('Archived'));
    await screen.findByText(totals);
    await act(async () => arrive());
    expect(screen.queryByText('Former Fund')).toBeNull();
    screen.getByText(totals);
  });

  it('tells two policies of one provider apart when choosing which to project', async () => {
    const answer = api.get.getMockImplementation()!;
    api.get.mockImplementation(async (path: string) => {
      if (path === schemas + 'retirement_pre')
        return { fields: [{ id: 'number', type: 'text', name: 'Policy number' }] };
      if (path === endpoint + 'false')
        return {
          policies: ['RA-1001', 'RA-2002'].map((number) => ({
            ...pre,
            id: number,
            data: { number },
          })),
        };
      return answer(path);
    });
    renderTab();
    await screen.findAllByText('RA-2002');
    fireEvent.click(button('Assumptions'));
    const picker = await screen.findByRole('dialog');
    fireEvent.click(within(picker).getByRole('button', { name: /RA-2002/ }));
    button('Project RA-2002');
    expect(picker.textContent).not.toContain('retirement_pre');
  });

  it('requires confirmation before permanently removing the selected policy', async () => {
    const { queryClient } = renderTab();
    await screen.findByText(totals);
    await chooseAction(/Delete permanently/);
    fireEvent.click(button('Cancel'));
    expect(api.delete).not.toHaveBeenCalled();
    await chooseAction(/Delete permanently/);
    fireEvent.click(button('Delete Policy'));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith(queryClient, 'client-1'));
    expect(api.delete).toHaveBeenCalledExactlyOnceWith(
      '/integrations/policies?id=pre&clientId=client-1',
    );
  });
});
