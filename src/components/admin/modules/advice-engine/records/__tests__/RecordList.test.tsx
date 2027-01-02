import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { sampleRecord } from '@/shared/advice-records/__tests__/sampleRecord';
import type { AdviceRecordSummary } from '@/shared/advice-records/record';
import { adviceRecordsApi } from '@/utils/advice-records/adviceRecordsApi';
import { RecordList } from '../RecordList';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const list = vi.spyOn(adviceRecordsApi, 'list');
const remove = vi.spyOn(adviceRecordsApi, 'remove');
const row = (over: Partial<AdviceRecordSummary>): AdviceRecordSummary => {
  const {
    content: _content,
    revision: _revision,
    createdAt: _createdAt,
    ...summary
  } = sampleRecord();
  return { ...summary, ...over };
};
const open = () => {
  const went = { onOpen: vi.fn(), onNew: vi.fn() };
  renderWithQueryClient(<RecordList {...went} />);
  return went;
};

beforeEach(() => {
  list.mockReset();
  remove.mockReset();
});

it('opens a record, and fetches the rest only when asked', async () => {
  list.mockResolvedValueOnce({ items: [row({ id: 'r1', number: 12 })], more: true });
  list.mockResolvedValueOnce({
    items: [
      row({ id: 'r2', number: 11, version: 2, status: 'final', clientNames: ['Oak Example'] }),
    ],
    more: false,
  });
  const { onOpen } = open();
  fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
  fireEvent.click(await screen.findByRole('button', { name: /Oak Example.*RoA-0011, version 2/ }));
  expect(onOpen).toHaveBeenCalledWith('r2');
  expect(list.mock.calls.map(([asked]) => asked?.offset)).toEqual([0, 1]);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull());
});

it('searches on the server, and says when nothing matches', async () => {
  list.mockResolvedValueOnce({ items: [], more: false });
  list.mockResolvedValue({ items: [], more: false });
  const { onNew } = open();
  expect(await screen.findByText('No Records of Advice yet')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search records'), { target: { value: ' maple ' } });
  expect(await screen.findByText('No record matches')).toBeTruthy();
  expect(list.mock.calls.at(-1)?.[0]).toEqual({ q: 'maple', offset: 0 });
  fireEvent.click(screen.getByRole('button', { name: 'New record' }));
  expect(onNew).toHaveBeenCalled();
});

it('deletes a draft after asking, and never offers that for a finished record', async () => {
  const draft = row({ id: 'r1', number: 12, status: 'draft' });
  const final = row({ id: 'r2', number: 11, status: 'final' });
  list.mockResolvedValueOnce({ items: [draft, final], more: false });
  list.mockResolvedValue({ items: [final], more: false });
  remove.mockResolvedValue({ deleted: true });
  open();
  const menu = async (name: string) =>
    fireEvent.pointerDown(await screen.findByRole('button', { name }), { button: 0 });
  await menu('Actions for RoA-0011');
  expect(await screen.findByRole('menuitem', { name: 'Open' })).toBeTruthy();
  expect(screen.queryByRole('menuitem', { name: 'Delete draft' })).toBeNull();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await menu('Actions for RoA-0012');
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete draft' }));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('r1'));
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Actions for RoA-0012' })).toBeNull(),
  );
});

it('says that the records did not load, and tries again', async () => {
  list.mockRejectedValueOnce(new Error('There is no connection right now.'));
  list.mockResolvedValue({ items: [row({})], more: false });
  open();
  fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
  expect(await screen.findByText('Cedar Example and Maple Example')).toBeTruthy();
});
