import { beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import { ADVICE_CONTRACTS } from '@/shared/advice-records/contracts';
import { sampleRecord } from '@/shared/advice-records/__tests__/sampleRecord';
import { adviceRecordsApi, type ShownRecord } from '@/utils/advice-records/adviceRecordsApi';
import { NewRecord } from '../NewRecord';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const search = vi.hoisted(() => ({ searchClients: vi.fn() }));
vi.mock('../../api', () => ({
  aiIntelligenceApi: search,
  adviceEngineApi: { ai: search, personnel: { getPersonnel: vi.fn() } },
}));
vi.mock('../sourceFile', async (original) => ({
  ...(await original<object>()),
  readSource: async (file: File) => ({ file, text: `Text of ${file.name}` }),
}));

const create = vi.spyOn(adviceRecordsApi, 'create');
const addFile = vi.spyOn(adviceRecordsApi, 'addFile');
vi.spyOn(adviceRecordsApi, 'contracts').mockResolvedValue([...ADVICE_CONTRACTS]);
const people = ['Cedar', 'Maple'].map((first_name) => ({
  ...{ user_id: first_name.toLowerCase(), first_name, last_name: 'Example' },
  email: `${first_name.toLowerCase()}@example.invalid`,
}));

const open = () => {
  const went = { onStarted: vi.fn(), onClose: vi.fn() };
  renderWithQueryClient(
    <DataRouter>
      <NewRecord {...went} />
    </DataRouter>,
  );
  return went;
};
const choose = async (field: string, name: string) => {
  const input = screen.getByLabelText(field);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: name } });
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`${name} Example`) }));
};
const topic = async (name: string) =>
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }));
const add = (...names: string[]) =>
  fireEvent.change(document.querySelector('input[type=file]')!, {
    target: { files: names.map((name) => new File(['x'], name)) },
  });
const shown: ShownRecord = {
  ...{ record: sampleRecord(), files: [], versions: [], filed: false, places: [], signing: null },
};

beforeEach(() => {
  create.mockReset().mockResolvedValue(shown);
  addFile.mockReset().mockResolvedValue(shown);
  vi.mocked(toast.error).mockClear();
  search.searchClients.mockResolvedValue({ clients: people, totalCount: 2 });
});

it('starts a record for a couple, with its topics, files and notes, and has it written', async () => {
  const { onStarted } = open();
  const write = screen.getByRole('button', { name: 'Write the record' });
  expect(write).toHaveProperty('disabled', true);
  await choose('Client', 'Cedar');
  fireEvent.click(screen.getByRole('button', { name: 'Add a second client' }));
  const second = screen.getByLabelText('Second client');
  fireEvent.change(second, { target: { value: 'Example' } });
  // Cedar is on the record already, so only Maple can be the second.
  await topic('Maple Example');
  await topic('Replace existing risk cover');
  expect(screen.getByText(/^Useful for this: /).textContent).toContain('Quote');
  add('Quote.pdf', 'clients.xlsx');
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('clients.xlsx'));
  fireEvent.change(screen.getByLabelText('Your notes'), { target: { value: 'Wants it cheaper' } });
  fireEvent.click(write);
  await waitFor(() => expect(onStarted).toHaveBeenCalledWith(shown.record.id, true));
  expect(create).toHaveBeenCalledWith({
    ...{ clientId: 'cedar', secondClientId: 'maple' },
    ...{ topics: ['risk-replacement'], notes: 'Wants it cheaper' },
  });
  expect(addFile.mock.calls).toEqual([
    [shown.record.id, expect.objectContaining({ name: 'Quote.pdf' }), 'Text of Quote.pdf'],
  ]);
});

it('does not write without a file that did not arrive, and names it', async () => {
  addFile.mockRejectedValueOnce(new Error('Too large'));
  const { onStarted } = open();
  await choose('Client', 'Cedar');
  await topic('Gap cover');
  add('Quote.pdf');
  fireEvent.click(screen.getByRole('button', { name: 'Write the record' }));
  await waitFor(() => expect(onStarted).toHaveBeenCalledWith(shown.record.id, false));
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Quote.pdf'));
});

it('keeps what was filled in when the record could not be started', async () => {
  create.mockRejectedValueOnce(new Error('There is no connection right now.'));
  const { onStarted } = open();
  await choose('Client', 'Cedar');
  await topic('Gap cover');
  fireEvent.click(screen.getByRole('button', { name: 'Fill it in myself' }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('There is no connection right now.'),
  );
  expect(onStarted).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Fill it in myself' }));
  await waitFor(() => expect(onStarted).toHaveBeenCalledWith(shown.record.id, false));
});

it('asks before what was filled in is thrown away', async () => {
  const { onClose } = open();
  await choose('Client', 'Cedar');
  fireEvent.click(screen.getByRole('button', { name: /Back to records/ }));
  expect(onClose).not.toHaveBeenCalled();
  expect(await screen.findByText(/This record is not started yet/)).toBeTruthy();
});
