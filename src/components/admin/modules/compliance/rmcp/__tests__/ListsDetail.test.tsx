import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { ScreeningEntry, StoredList } from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import { PageTitleContext } from '../../pageTitle';
import { ListDetail } from '../ListDetail';
import {
  button,
  click,
  liveState,
  makeList,
  makePages,
  makePeople,
  peopleResult,
  renderScreen,
  type,
} from './ConfigHarness';

let allowed: string[] = [];

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    isSuperAdmin: false,
    canDo: (_module: string, capability: string) => allowed.includes(capability),
  }),
}));
vi.mock('../../subjects', () => ({ usePeople: () => peopleResult(makePeople(2)) }));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      listEntries: vi.fn(),
      addListEntry: vi.fn(),
      removeListEntry: vi.fn(),
      deleteList: vi.fn(),
      uploadList: vi.fn(),
      screenBatch: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);

const ENTRIES: ScreeningEntry[] = [
  {
    name: 'Osama Example',
    aliases: ['O. Example', 'Abu Example'],
    dob: '1971',
    reference: 'QDi.001',
    details: 'Listed 2001',
  },
  { name: 'Example Trading Ltd', kind: 'entity' },
];

const WATCH = makeList({
  id: 'watch',
  name: 'Internal watchlist',
  publisher: '',
  type: 'internal',
  required: false,
  editable: true,
  entries: 1,
  history: [
    {
      versionDate: '2026-11-20',
      entries: 1,
      added: 1,
      removed: 0,
      fileName: '',
      uploadedBy: '',
      uploadedAt: '2026-11-20T10:00:00.000Z',
    },
  ],
});

async function setup(
  list: StoredList = makeList(),
  entries: ScreeningEntry[] = ENTRIES,
  total = list.entries,
) {
  api.listEntries.mockResolvedValue({ list, entries, total });
  const pages = makePages();
  const setTitle = vi.fn();
  renderScreen(
    <PageTitleContext.Provider value={setTitle}>
      <ListDetail listId={list.id} pages={pages} />
    </PageTitleContext.Provider>,
  );
  await screen.findByRole('heading', { name: list.name });
  return { pages, setTitle };
}

const dialog = () => screen.getByRole('dialog');

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit', 'delete', 'approve'];
  api.rmcp.mockResolvedValue(liveState());
});

describe('ListDetail', () => {
  it('shows the list’s facts, its entries and every version loaded', async () => {
    const { pages, setTitle } = await setup();
    expect(setTitle).toHaveBeenCalledWith('UN Security Council list');
    expect(screen.getByText('United Nations · Required by FICA')).toBeTruthy();
    expect(screen.getByText('Sanctions')).toBeTruthy();
    expect(screen.getByText('Last by Shawn Francisco')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Showing 2 of 1 234');
    expect(
      screen.getByText('Only the first 2 are shown. Search to find a particular entry.'),
    ).toBeTruthy();

    const table = within(screen.getByRole('table'));
    expect(table.getByText('Osama Example')).toBeTruthy();
    expect(table.getByText('O. Example; Abu Example')).toBeTruthy();
    expect(table.getByText('QDi.001')).toBeTruthy();
    expect(table.getByText('· Entity')).toBeTruthy();
    // The official list cannot be edited entry by entry.
    expect(table.queryByRole('button', { name: /Remove/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add person' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete this list' })).toBeNull();

    expect(screen.getByText('consolidated.xml')).toBeTruthy();
    expect(screen.getByText('· in use')).toBeTruthy();
    expect(screen.getByText(/^Shawn Francisco, 20 Nov 2026/)).toBeTruthy();

    click('Back to screening lists');
    expect(pages.close).toHaveBeenCalled();
  });

  it('searches after a pause, not on every keystroke', async () => {
    await setup();
    expect(api.listEntries.mock.calls[0].slice(0, 2)).toEqual(['un', '']);
    const search = screen.getByRole('searchbox', { name: 'Search entries' });
    type(search, 'os');
    type(search, ' osama ');
    api.listEntries.mockResolvedValue({ list: makeList(), entries: [], total: 0 });
    await waitFor(() => expect(api.listEntries).toHaveBeenCalledTimes(2));
    expect(api.listEntries.mock.calls[1].slice(0, 2)).toEqual(['un', 'osama']);
    expect(await screen.findByText('No entries match')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Showing 0 of 0');
  });

  it('opens the upload and screen-everyone dialogs', async () => {
    await setup();
    click('Upload new version');
    expect(
      within(dialog()).getByRole('heading', {
        name: 'Upload a new version of UN Security Council list',
      }),
    ).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    click('Screen everyone');
    expect(
      within(dialog()).getByRole('heading', {
        name: 'Screen everyone against UN Security Council list',
      }),
    ).toBeTruthy();
  });

  it('says when a list has nothing loaded', async () => {
    await setup(makeList({ versionDate: '', entries: 0, history: [], required: false }), [], 0);
    expect(screen.getByText('This list has no entries')).toBeTruthy();
    expect(screen.getByText('Never uploaded')).toBeTruthy();
    expect(screen.getByText('Nothing loaded yet')).toBeTruthy();
    expect(screen.getByText('The first upload appears here.')).toBeTruthy();
    expect(screen.getByText('United Nations · Optional')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Screen everyone' })).toBeNull();
  });

  it('deletes a list that is not required and returns to the lists', async () => {
    api.deleteList.mockResolvedValue({ ok: true });
    const { pages } = await setup(
      makeList({ id: 'pep', name: 'Commercial PEP list', required: false }),
    );
    click('Delete this list');
    let confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.deleteList).not.toHaveBeenCalled();

    click('Delete this list');
    confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete list' }));
    await waitFor(() => expect(pages.close).toHaveBeenCalled());
    expect(api.deleteList.mock.calls[0][0]).toBe('pep');
    expect(toast.success).toHaveBeenCalledWith('Commercial PEP list deleted');
  });

  it('reports a failed delete and stays on the list', async () => {
    api.deleteList.mockRejectedValue(new Error('In use'));
    const { pages } = await setup(makeList({ id: 'pep', required: false }));
    click('Delete this list');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete list' }),
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('In use'));
    expect(pages.close).not.toHaveBeenCalled();
  });

  it('is read-only without permission to edit', async () => {
    allowed = ['view'];
    await setup(WATCH, [{ name: 'John Declined', reference: 'W-1' }]);
    expect(screen.queryByRole('button', { name: 'Add person' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Screen everyone' })).toBeNull();
  });

  it('says the list could not be loaded and retries', async () => {
    api.listEntries.mockRejectedValue(new Error('offline'));
    const pages = makePages();
    renderScreen(<ListDetail listId="un" pages={pages} />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'This list could not be loaded.',
    );
    click('Back to screening lists');
    expect(pages.close).toHaveBeenCalled();
    api.listEntries.mockResolvedValue({ list: makeList(), entries: ENTRIES, total: 2 });
    click('Try again');
    await screen.findByRole('heading', { name: 'UN Security Council list' });
    expect(screen.queryByText(/Only the first/)).toBeNull();
  });
});

describe('ListDetail: the firm’s own watchlist', () => {
  const entry: ScreeningEntry = {
    name: 'John Declined',
    dob: '1975-02-03',
    reference: 'W-1',
    details: 'Declined in 2025',
  };

  it('describes itself as the firm’s own list, kept by hand', async () => {
    await setup(WATCH, [entry]);
    expect(screen.getByText('Your own list')).toBeTruthy();
    expect(screen.getByText('Kept by hand')).toBeTruthy();
    expect(screen.getByText('Last changed')).toBeTruthy();
    expect(screen.getByText('Changed by hand')).toBeTruthy();
    expect(screen.getByText('Last by someone')).toBeTruthy();
    expect(screen.getByText(/^Someone, 20 Nov 2026/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Upload new version' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete this list' })).toBeNull();
  });

  it('adds a person, sending only what was filled in', async () => {
    api.addListEntry.mockResolvedValue(WATCH);
    await setup(WATCH, [entry]);
    click('Add person');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add person' }));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'Enter the person’s name.',
    );

    type(within(dialog()).getByLabelText('Full name'), ' Peter Exited ');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add person' }));
    await waitFor(() =>
      expect(api.addListEntry).toHaveBeenCalledWith('watch', { name: 'Peter Exited' }),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Peter Exited added to the list'),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    click('Add person');
    type(within(dialog()).getByLabelText('Full name'), 'Mary Reported');
    type(within(dialog()).getByLabelText('ID or passport number'), ' 7001010000000 ');
    type(within(dialog()).getByLabelText('Date of birth'), '1970-01-01');
    type(within(dialog()).getByLabelText('Why they are on the list'), ' Exited 2026 ');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add person' }));
    await waitFor(() =>
      expect(api.addListEntry).toHaveBeenLastCalledWith('watch', {
        name: 'Mary Reported',
        idNumber: '7001010000000',
        dob: '1970-01-01',
        details: 'Exited 2026',
      }),
    );
  });

  it('shows why a person could not be added', async () => {
    api.addListEntry.mockRejectedValue(new Error('Already on the list'));
    await setup(WATCH, [entry]);
    click('Add person');
    type(within(dialog()).getByLabelText('Full name'), 'John Declined');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add person' }));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('Already on the list');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('removes a person after confirming', async () => {
    api.removeListEntry.mockResolvedValue(WATCH);
    await setup(WATCH, [entry, { name: 'No Reference' }]);
    click('Remove John Declined');
    let confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('Remove John Declined from the list?')).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.removeListEntry).not.toHaveBeenCalled();

    // The phone layout has its own Remove button under the name.
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.removeListEntry).toHaveBeenCalledWith('watch', 'W-1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('John Declined removed'));

    // An entry with no reference cannot be addressed, so nothing is asked.
    click('Remove No Reference');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.removeListEntry).toHaveBeenCalledTimes(1);
  });

  it('reports a failed removal', async () => {
    api.removeListEntry.mockRejectedValue(new Error('Not found'));
    await setup(WATCH, [entry]);
    click('Remove John Declined');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' }),
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not found'));
  });

  it('explains an empty watchlist', async () => {
    await setup(makeList({ ...WATCH, entries: 0, history: [] }), [], 0);
    expect(screen.getByText('Nobody on the list')).toBeTruthy();
    expect(screen.getByText('Each person added or removed is recorded here.')).toBeTruthy();
    expect(button('Add person')).toBeTruthy();
  });
});
