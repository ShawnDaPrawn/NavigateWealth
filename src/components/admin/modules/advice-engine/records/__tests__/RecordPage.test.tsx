import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import {
  sampleContent,
  sampleRecord,
  untouched,
} from '@/shared/advice-records/__tests__/sampleRecord';
import { ADVICE_CONTRACTS } from '@/shared/advice-records/contracts';
import { recordGaps } from '@/shared/advice-records/gaps';
import type { AdviceRecord } from '@/shared/advice-records/record';
import {
  adviceRecordsApi,
  AdviceRecordsApiError,
  type ShownRecord,
} from '@/utils/advice-records/adviceRecordsApi';
import { snapshot } from '@/utils/query/persistedQueryCache';
import { RecordPage } from '../RecordPage';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../RecordPreview', () => ({
  RecordPreview: ({ revision }: { revision: number }) => <div>Document at {revision}</div>,
}));
const files = vi.hoisted(() => ({ saveFile: vi.fn() }));
vi.mock('@/utils/platform/saveFile', () => files);
vi.mock('../../hooks/usePersonnel', () => ({
  usePersonnel: () => ({ data: [], isError: false }),
}));

const api = {
  get: vi.spyOn(adviceRecordsApi, 'get'),
  save: vi.spyOn(adviceRecordsApi, 'save'),
  write: vi.spyOn(adviceRecordsApi, 'write'),
  finish: vi.spyOn(adviceRecordsApi, 'finish'),
  newVersion: vi.spyOn(adviceRecordsApi, 'newVersion'),
  remove: vi.spyOn(adviceRecordsApi, 'remove'),
  pdf: vi.spyOn(adviceRecordsApi, 'pdf'),
  contracts: vi.spyOn(adviceRecordsApi, 'contracts'),
};

const shown = (over: Partial<AdviceRecord> = {}, rest: Partial<ShownRecord> = {}): ShownRecord => {
  const record = sampleRecord({ status: 'draft', revision: 3, ...over });
  const { id, version, status, finalisedAt } = record;
  return {
    ...{ record, filed: true, files: [], places: [], signing: null },
    versions: [{ id, version, status, finalisedAt }],
    ...rest,
  };
};
const open = (writeNow = false) => {
  const went = { onOpen: vi.fn(), onClose: vi.fn() };
  const { queryClient } = renderWithQueryClient(
    <DataRouter>
      <RecordPage id="r1" writeNow={writeNow} {...went} />
    </DataRouter>,
  );
  return { ...went, queryClient };
};
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const agree = async (name: string) =>
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name }));

beforeEach(() => {
  for (const spy of Object.values(api)) spy.mockReset();
  vi.mocked(toast.error).mockClear();
  files.saveFile.mockReset();
  api.save.mockImplementation(async (_id, revision) => ({ revision: revision + 1, updatedAt: '' }));
});

// The page keeps its own copy from the first answer on, so after a reload the
// copy of an earlier visit would stay: a finished record came back as a draft.
it('is not opened from the saved copy of an earlier visit', async () => {
  api.get.mockResolvedValue(shown());
  const { queryClient } = open();
  await screen.findByRole('button', { name: 'Finish' });
  expect(snapshot(queryClient).queries).toEqual([]);
});

describe('a draft', () => {
  it('asks what is open, and saves the answer where it belongs', async () => {
    const content = untouched(['gap-cover']);
    api.get.mockResolvedValue(shown({ content }));
    open();
    const [question] = content.topics[0].contract.questions;
    const field = await screen.findByLabelText(question.ask);
    fireEvent.change(field, { target: { value: 'Top plan of a made-up scheme' } });
    await waitFor(() => expect(api.save).toHaveBeenCalled(), { timeout: 3000 });
    expect(api.save.mock.calls[0][2].topics[0].answers[question.id]).toBe(
      'Top plan of a made-up scheme',
    );
    // It stays in the list, so the one under it does not jump to the keyboard.
    expect(screen.getByLabelText(question.ask)).toBe(field);
  });

  it('is finished whatever is still open, after saying how much that is', async () => {
    const content = untouched(['gap-cover']);
    api.get.mockResolvedValue(shown({ content }));
    api.finish.mockResolvedValue(shown({ content, status: 'final', revision: 4 }));
    open();
    await press('Finish');
    const open_ = recordGaps(content).length;
    expect((await screen.findByRole('alertdialog')).textContent).toContain(
      `${open_} points are still open and will be printed in it.`,
    );
    await agree('Finish');
    expect(await screen.findByText('Finished')).toBeTruthy();
    expect(api.finish).toHaveBeenCalledWith(sampleRecord().id, 3);
    expect(screen.getByRole('button', { name: 'New version' })).toBeTruthy();
  });

  it('is written once when it was just started, and keeps what came back', async () => {
    const content = untouched(['gap-cover']);
    api.get.mockResolvedValue(shown({ content }));
    const written = structuredClone(content);
    written.topics[0].recommendation = 'We recommend the made-up gap cover.';
    api.write.mockResolvedValue({
      ...shown({ content: written, revision: 5 }),
      failed: ['overview'],
    });
    open(true);
    expect(await screen.findByText('We recommend the made-up gap cover.')).toBeTruthy();
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/could not write all of it/)).toBeTruthy();
    await press('Try again');
    await waitFor(() => expect(api.write).toHaveBeenCalledTimes(2));
  });

  it('warns when somebody else changed it, and shows the newest', async () => {
    const content = sampleContent();
    api.get.mockResolvedValue(shown({ content }));
    api.save.mockRejectedValue(new AdviceRecordsApiError('Changed', 409, 'RECORD_CHANGED'));
    open();
    const notes = await screen.findByLabelText('Your notes, for the assistant only');
    fireEvent.change(notes, { target: { value: 'Mine' } });
    expect(
      await screen.findByText('This record was changed somewhere else.', {}, { timeout: 3000 }),
    ).toBeTruthy();
    api.get.mockResolvedValue(shown({ content: { ...content, notes: 'Theirs' }, revision: 8 }));
    await press('Show the newest');
    await waitFor(() =>
      expect(screen.getByLabelText('Your notes, for the assistant only')).toHaveProperty(
        'value',
        'Theirs',
      ),
    );
  });

  it('gets a topic more, which is written with a new summary', async () => {
    const content = untouched(['gap-cover']);
    api.get.mockResolvedValue(shown({ content }));
    api.contracts.mockRejectedValueOnce(new Error('No connection'));
    api.contracts.mockResolvedValue([...ADVICE_CONTRACTS]);
    api.write.mockResolvedValue({ ...shown({ content, revision: 5 }), failed: [] });
    open();
    await press('Add a topic');
    expect(await screen.findByText('The topics did not load')).toBeTruthy();
    await press('Try again');
    const title = ADVICE_CONTRACTS.find(({ id }) => id === 'funeral-cover')!.title;
    await press(new RegExp(title));
    await press('Add the topic');
    await waitFor(() =>
      expect(api.write).toHaveBeenCalledWith(
        sampleRecord().id,
        ['funeral-cover', 'summary'],
        undefined,
      ),
    );
    expect(api.save.mock.calls[0][2].topics.map(({ id }) => id)).toEqual([
      'gap-cover',
      'funeral-cover',
    ]);
  });

  it('takes a topic out, and is deleted, only after asking', async () => {
    api.get.mockResolvedValue(shown());
    api.remove.mockResolvedValue({ deleted: true });
    const { onClose } = open();
    const [first] = sampleContent().topics;
    fireEvent.click(
      (await screen.findAllByRole('button', { name: new RegExp(first.contract.title) })).at(-1)!,
    );
    await press('Remove this topic');
    api.write.mockResolvedValue({ ...shown({ revision: 9 }), failed: [] });
    await agree('Remove');
    await waitFor(() =>
      expect(api.write).toHaveBeenCalledWith(sampleRecord().id, ['summary'], undefined),
    );
    expect(api.save.mock.calls[0][2].topics.map(({ id }) => id)).not.toContain(first.id);

    fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions' }), { button: 0 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete draft' }));
    await agree('Delete');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe('a finished record', () => {
  const final = { status: 'final', finalisedAt: '2027-01-04T08:00:00Z' } as const;

  it('downloads under its reference, and gives a new version to correct', async () => {
    api.get.mockResolvedValue(shown(final));
    api.pdf.mockResolvedValue(new Blob(['%PDF']));
    api.newVersion.mockResolvedValue(shown({ id: 'r2', version: 2 }));
    const { onOpen } = open();
    await press('Download PDF');
    await waitFor(() => expect(files.saveFile).toHaveBeenCalled());
    expect(files.saveFile.mock.calls[0][1]).toBe('RoA-0012 Cedar Example and Maple Example.pdf');
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    await press('New version');
    await agree('Start new version');
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('r2'));
  });

  it('opens the version that was started already', async () => {
    const versions = [
      { id: 'r2', version: 2, status: 'draft' as const, finalisedAt: null },
      { id: sampleRecord().id, version: 1, ...final },
    ];
    api.get.mockResolvedValue(shown(final, { versions }));
    const { onOpen } = open();
    await press('Open the new version');
    expect(onOpen).toHaveBeenCalledWith('r2');
    expect(api.newVersion).not.toHaveBeenCalled();
  });

  it('is filed with the client’s documents on a second try', async () => {
    api.get.mockResolvedValue(shown(final, { filed: false }));
    api.finish.mockResolvedValue(shown(final));
    open();
    await press('File it now');
    await waitFor(() => expect(screen.queryByText(/not with the client/)).toBeNull());
  });
});

it('says that there is no such record, and that one did not load', async () => {
  api.get.mockRejectedValue(new AdviceRecordsApiError('No such record', 404, 'NOT_FOUND'));
  open();
  expect(await screen.findByText(/does not exist, or you do not have access/)).toBeTruthy();
});
