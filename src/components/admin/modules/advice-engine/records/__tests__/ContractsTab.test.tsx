import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import type { ContractEntry } from '@/shared/advice-records/contract';
import { ADVICE_CONTRACTS } from '@/shared/advice-records/contracts';
import { adviceRecordsApi } from '@/utils/advice-records/adviceRecordsApi';
import { ContractsTab } from '../ContractsTab';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const gap = ADVICE_CONTRACTS.find(({ id }) => id === 'gap-cover')!;
const entry = (over: Partial<ContractEntry> = {}): ContractEntry => ({
  ...{ contract: gap, version: 0, from: 'library', hidden: false },
  ...over,
});
const api = {
  contractEntries: vi.spyOn(adviceRecordsApi, 'contractEntries'),
  addContract: vi.spyOn(adviceRecordsApi, 'addContract'),
  saveContract: vi.spyOn(adviceRecordsApi, 'saveContract'),
  resetContract: vi.spyOn(adviceRecordsApi, 'resetContract'),
};
const open = (search = '') =>
  renderWithQueryClient(
    <DataRouter initialEntries={[`/admin?module=advice-engine&tab=roa-contracts${search}`]}>
      <ContractsTab />
    </DataRouter>,
  );
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));

beforeEach(() => {
  for (const spy of Object.values(api)) spy.mockReset();
  vi.mocked(toast.success).mockClear();
  api.contractEntries.mockResolvedValue([entry()]);
  const changed = { id: gap.id, contracts: [entry({ from: 'changed', version: 1 })] };
  for (const spy of [api.addContract, api.saveContract, api.resetContract])
    spy.mockResolvedValue(changed);
});

describe('the contracts', () => {
  it('open on what they ask and disclose, and say which ones were changed', async () => {
    open();
    await press(/^Gap cover/);
    expect(screen.getByText(gap.questions[0].ask)).toBeTruthy();
    expect(screen.getByText(gap.disclosures[0])).toBeTruthy();
    expect(screen.queryByText('Changed')).toBeNull();
    await press('Edit contract');
    fireEvent.change(await screen.findByLabelText('In one line'), { target: { value: 'Ours' } });
    await press('Save');
    expect(await screen.findByText('Changed')).toBeTruthy();
    expect(api.saveContract).toHaveBeenCalledWith(gap.id, {
      ...{ version: 0, hidden: false, contract: { ...gap, about: 'Ours' } },
    });
  });

  it('take a question and a disclosure more, and can be kept from new records', async () => {
    open('&contract=gap-cover');
    await press('Add a question');
    const at = gap.questions.length + 1;
    const field = (name: string) =>
      screen.getByLabelText(`What the adviser is asked, question ${at}: ${name}`);
    fireEvent.change(field('Name in the record'), { target: { value: 'Pets' } });
    fireEvent.change(field('Question'), { target: { value: 'Are there pets?' } });
    await press('Add a disclosure');
    fireEvent.click(screen.getByRole('switch', { name: 'Offered for new records' }));
    await press('Save');
    await waitFor(() => expect(api.saveContract).toHaveBeenCalled());
    const [, sent] = api.saveContract.mock.calls[0];
    expect(sent.hidden).toBe(true);
    expect(sent.contract.questions.at(-1)).toEqual({ label: 'Pets', ask: 'Are there pets?' });
    expect(sent.contract.questions[0].id).toBe(gap.questions[0].id);
  });

  it('can be added', async () => {
    open('&contract=new');
    const save = await screen.findByRole('button', { name: 'Save' });
    expect(save).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Pet insurance' } });
    await press('Save');
    await waitFor(() => expect(api.addContract).toHaveBeenCalled());
    expect(api.addContract.mock.calls[0][0].contract.title).toBe('Pet insurance');
  });

  it('go back to the original wording after a question', async () => {
    api.contractEntries.mockResolvedValue([entry({ from: 'changed', version: 4 })]);
    open('&contract=gap-cover');
    await press('Original wording');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Undo the changes',
      }),
    );
    await waitFor(() => expect(api.resetContract).toHaveBeenCalledWith(gap.id, 4));
  });

  it('are changed on the newest version, also when an older one is at hand', async () => {
    const theirs = entry({ contract: { ...gap, about: 'Theirs' }, from: 'changed', version: 7 });
    api.contractEntries.mockResolvedValueOnce([entry()]).mockResolvedValue([theirs]);
    open();
    await press(/^Gap cover/);
    await press('Edit contract');
    const about = await screen.findByLabelText('In one line');
    expect(about).toHaveProperty('value', 'Theirs');
    fireEvent.change(about, { target: { value: 'Ours' } });
    await press('Save');
    await waitFor(() => expect(api.saveContract.mock.calls[0]?.[1].version).toBe(7));
  });

  it('say so when one did not load, and when there is no such one', async () => {
    api.contractEntries.mockRejectedValueOnce(new Error('No connection'));
    open('&contract=made-up');
    expect(await screen.findByText('The contract did not load')).toBeTruthy();
    await press('Try again');
    expect(await screen.findByText('This contract does not exist')).toBeTruthy();
  });

  it('keep what was typed when a save is refused', async () => {
    api.saveContract.mockRejectedValue(new Error('Somebody else changed this contract.'));
    api.contractEntries
      .mockResolvedValueOnce([entry()])
      .mockResolvedValue([entry({ from: 'changed', version: 1 })]);
    open('&contract=gap-cover');
    fireEvent.change(await screen.findByLabelText('In one line'), { target: { value: 'Ours' } });
    await press('Save');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Somebody else changed this contract.'),
    );
    expect(screen.getByLabelText('In one line')).toHaveProperty('value', 'Ours');
    // Trying again still names the version it was opened at, so it is refused again.
    await waitFor(() => expect(api.contractEntries).toHaveBeenCalledTimes(2));
    await press('Save');
    await waitFor(() => expect(api.saveContract).toHaveBeenCalledTimes(2));
    expect(api.saveContract.mock.calls[1][1].version).toBe(0);
  });
});
