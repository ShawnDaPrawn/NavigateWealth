import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { ScreeningAlert, StoredList } from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import { today } from '../../format';
import type { Person } from '../../subjects';
import { ListsPage } from '../ListsPage';
import { completeCompany, makeEntity, makeRelated } from './entityFixtures';
import { count, listAge, nextSteps } from '../lists/listHelpers';
import {
  button,
  click,
  liveConfig,
  liveState,
  makeAlert,
  makeList,
  makePages,
  makePeople,
  peopleResult,
  renderScreen,
  type,
} from './ConfigHarness';

let allowed: string[] = [];
let people: Person[] = [];
let peopleLoading = false;

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    isSuperAdmin: false,
    canDo: (_module: string, capability: string) => allowed.includes(capability),
  }),
}));
vi.mock('../../subjects', () => ({ usePeople: () => peopleResult(people, peopleLoading) }));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      entities: vi.fn(),
      lists: vi.fn(),
      createList: vi.fn(),
      uploadList: vi.fn(),
      deleteList: vi.fn(),
      screenBatch: vi.fn(),
      screeningHistory: vi.fn(),
      startScreeningRun: vi.fn(),
      finishScreeningRun: vi.fn(),
      decideAlert: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);

/** A date `days` before today, as YYYY-MM-DD. */
function daysAgo(days: number) {
  const d = new Date(Date.parse(today() + 'T00:00:00Z') - days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

const UN = makeList({ versionDate: daysAgo(3) });
const PEP = makeList({
  id: 'pep',
  name: 'Commercial PEP list',
  publisher: 'Acme Data',
  type: 'pep',
  required: false,
  versionDate: daysAgo(200),
  entries: 50,
});
const WATCH = makeList({
  id: 'watch',
  name: 'Internal watchlist',
  publisher: '',
  type: 'internal',
  required: false,
  editable: true,
  versionDate: '',
  entries: 0,
  history: [],
});
const TFS = makeList({
  id: 'tfs',
  name: 'Targeted financial sanctions list',
  publisher: 'Financial Intelligence Centre',
  versionDate: '',
  entries: 0,
  history: [],
});

async function setup(lists: StoredList[] = [UN, PEP, WATCH], alerts: ScreeningAlert[] = []) {
  api.lists.mockResolvedValue({ lists, alerts });
  const pages = makePages();
  renderScreen(<ListsPage pages={pages} />);
  await screen.findByRole('heading', { name: 'Screening lists' });
  return pages;
}

const card = (name: string) =>
  screen.getByRole('heading', { name }).closest('.ds-card') as HTMLElement;
const dialog = () => screen.getByRole('dialog');

function chooseFile(name = 'list.csv') {
  const file = new File(['name\nJohn Doe'], name, { type: 'text/csv' });
  fireEvent.change(within(dialog()).getByLabelText('List file'), { target: { files: [file] } });
  return file;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit', 'delete', 'approve'];
  people = makePeople(3);
  peopleLoading = false;
  const live = liveConfig();
  live.settings.listStaleDays = 90;
  live.settings.matchThreshold = 88;
  api.rmcp.mockResolvedValue(liveState({ live }));
  api.entities.mockResolvedValue([]);
  api.screeningHistory.mockResolvedValue({ runs: [], nightly: null });
  api.startScreeningRun.mockRejectedValue(new Error('history is off in these tests'));
});

describe('listHelpers', () => {
  it('works out how current a list is', () => {
    expect(listAge(makeList({ versionDate: '2026-11-01' }), 90, '2026-11-29')).toMatchObject({
      state: 'current',
      days: 28,
      label: 'Current',
      tone: 'ok',
    });
    expect(listAge(makeList({ versionDate: '2026-06-01' }), 90, '2026-11-29')).toMatchObject({
      state: 'stale',
      label: '181 days old',
      tone: 'warn',
      urgent: false,
    });
    expect(listAge(makeList({ versionDate: '', entries: 0 }), 90)).toMatchObject({
      state: 'empty',
      label: 'Never uploaded',
      tone: 'bad',
      urgent: true,
    });
    expect(listAge(makeList({ entries: 0, required: false }), 90)).toMatchObject({
      tone: 'warn',
      urgent: false,
    });
    expect(listAge(makeList({ editable: true, entries: 0 }), 90).label).toBe('Nobody on it yet');
    expect(listAge(makeList({ editable: true, entries: 4 }), 90).label).toBe('Kept by hand');
  });

  it('groups thousands and names the next steps for each kind of list', () => {
    expect(count(1234567)).toBe('1 234 567');
    expect(count(12)).toBe('12');
    expect(nextSteps({ listType: 'sanctions' }).join(' ')).toMatch(
      /Freeze.*Do not deal.*Report to/,
    );
    expect(nextSteps({ listType: 'pep' })[1]).toMatch(/Senior management must approve/);
    expect(nextSteps({ listType: 'internal' })[1]).toMatch(/Tell the compliance officer/);
  });
});

describe('ListsPage: the lists', () => {
  it('shows a card per list with its facts and how current it is', async () => {
    const pages = await setup();
    const un = within(card('UN Security Council list'));
    expect(un.getByText('United Nations')).toBeTruthy();
    expect(un.getByText('Sanctions')).toBeTruthy();
    expect(un.getByText('Required by FICA')).toBeTruthy();
    expect(un.getByText('Current')).toBeTruthy();
    expect(un.getByText('1 234')).toBeTruthy();
    expect(un.queryByRole('button', { name: /^Delete/ })).toBeNull();

    const pep = within(card('Commercial PEP list'));
    expect(pep.getByText('Politically exposed persons')).toBeTruthy();
    expect(pep.getByText('200 days old')).toBeTruthy();
    expect(pep.queryByText('Required by FICA')).toBeNull();

    const watch = within(card('Internal watchlist'));
    expect(watch.getByText('Your own list')).toBeTruthy();
    expect(watch.getByText('No publisher recorded')).toBeTruthy();
    expect(watch.getByText('None yet')).toBeTruthy();
    expect(watch.queryByRole('button', { name: /^Upload/ })).toBeNull();
    expect(watch.queryByRole('button', { name: /^Screen everyone/ })).toBeNull();

    // The stale list is called out, using the RMCP's own limit.
    expect(screen.getByText('Commercial PEP list is 200 days old.')).toBeTruthy();
    expect(screen.getByText('90 days')).toBeTruthy();
    expect(screen.getByText('88% similarity')).toBeTruthy();

    click('Open UN Security Council list');
    expect(pages.openList).toHaveBeenCalledWith('un');
    click('Change in Configuration');
    expect(pages.openRmcp).toHaveBeenCalledWith('config', 'reporting');
  });

  it('warns loudly about a required list that was never uploaded', async () => {
    await setup([TFS, UN]);
    expect(screen.getByRole('alert').textContent).toContain(
      'Targeted financial sanctions list has never been uploaded.',
    );
    expect(
      within(card('Targeted financial sanctions list')).getByText(/Required by law and empty/),
    ).toBeTruthy();
    click('Upload it now');
    expect(
      within(dialog()).getByRole('heading', {
        name: 'Upload a new version of Targeted financial sanctions list',
      }),
    ).toBeTruthy();
    expect(within(dialog()).getByText(/This list has never been loaded/)).toBeTruthy();
  });

  it('counts several required lists that were never uploaded', async () => {
    await setup([TFS, makeList({ id: 'un', versionDate: '', entries: 0 })]);
    expect(screen.getByRole('alert').textContent).toContain(
      '2 lists required by FICA have never been uploaded.',
    );
    expect(screen.queryByRole('button', { name: 'Upload it now' })).toBeNull();
  });

  it('falls back to 90 days and 85% before any RMCP exists', async () => {
    api.rmcp.mockResolvedValue({ live: null, draft: null, versions: [] });
    await setup([makeList({ versionDate: daysAgo(100) })]);
    expect(await screen.findByText('UN Security Council list is 100 days old.')).toBeTruthy();
    expect(screen.getByText('85% similarity')).toBeTruthy();
  });

  it('deletes a list that is not required, after confirming', async () => {
    api.deleteList.mockResolvedValue({ ok: true });
    await setup();
    click('Delete Commercial PEP list');
    let confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.deleteList).not.toHaveBeenCalled();

    click('Delete Commercial PEP list');
    confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/New reports stop checking against it/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete list' }));
    await waitFor(() => expect(api.deleteList).toHaveBeenCalledTimes(1));
    expect(api.deleteList.mock.calls[0][0]).toBe('pep');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Commercial PEP list deleted'));
  });

  it('reports a failed delete', async () => {
    api.deleteList.mockRejectedValue(new Error('In use'));
    await setup();
    click('Delete Commercial PEP list');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete list' }),
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('In use'));
  });

  it('adds a list and goes straight on to uploading its file', async () => {
    const created = makeList({
      id: 'au',
      name: 'Australian sanctions list',
      required: false,
      versionDate: '',
      entries: 0,
    });
    api.createList.mockResolvedValue(created);
    await setup();
    click('Add list');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add list' }));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('Give the list a name.');

    type(within(dialog()).getByLabelText('Name'), ' Australian sanctions list ');
    type(within(dialog()).getByLabelText('Published by'), 'DFAT');
    fireEvent.change(within(dialog()).getByLabelText('Type'), { target: { value: 'other' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add list' }));
    await waitFor(() => expect(api.createList).toHaveBeenCalledTimes(1));
    expect(api.createList.mock.calls[0][0]).toEqual({
      name: 'Australian sanctions list',
      publisher: 'DFAT',
      type: 'other',
    });
    expect(
      await screen.findByRole('heading', {
        name: 'Upload a new version of Australian sanctions list',
      }),
    ).toBeTruthy();
  });

  it('shows why a list could not be added', async () => {
    api.createList.mockRejectedValue(new Error('A list with that name exists'));
    await setup();
    click('Add list');
    type(within(dialog()).getByLabelText('Name'), 'UN Security Council list');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Add list' }));
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'A list with that name exists',
    );
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('hides every change when the person may only read', async () => {
    allowed = ['view'];
    await setup([TFS, PEP, WATCH], [makeAlert()]);
    expect(screen.queryByRole('button', { name: 'Add list' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Upload/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Screen everyone/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Confirmed match/ })).toBeNull();
    expect(button('Open Commercial PEP list')).toBeTruthy();
  });

  it('says the lists could not be loaded and retries', async () => {
    api.lists.mockRejectedValue(new Error('offline'));
    renderScreen(<ListsPage pages={makePages()} />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The screening lists could not be loaded.',
    );
    api.lists.mockResolvedValue({ lists: [UN], alerts: [] });
    click('Try again');
    await screen.findByRole('heading', { name: 'Screening lists' });
  });
});

describe('ListsPage: uploading and screening', () => {
  const uploaded = {
    list: makeList({ versionDate: '2026-11-25', entries: 1300 }),
    format: 'un-xml',
    skipped: 2,
    added: 70,
    removed: 4,
  };

  it('explains the formats, needs a file, uploads it and shows what was read', async () => {
    api.uploadList.mockResolvedValue(uploaded);
    await setup();
    click('Upload new version of UN Security Council list');
    expect(within(dialog()).getByText('CSV, XML or JSON, up to 40 MB.')).toBeTruthy();
    expect(within(dialog()).getByText('Any CSV with a column called name')).toBeTruthy();
    expect(within(dialog()).getByText(/1 234 entries/)).toBeTruthy();

    click('Replace the list');
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'Choose the file to upload.',
    );
    expect(api.uploadList).not.toHaveBeenCalled();

    const file = chooseFile('consolidated.xml');
    type(within(dialog()).getByLabelText('Date the list was published'), '2026-11-25');
    click('Replace the list');
    await screen.findByRole('heading', { name: 'UN Security Council list replaced' });
    expect(api.uploadList).toHaveBeenCalledWith('un', file, '2026-11-25', expect.any(Function));
    expect(within(dialog()).getByText('XML, in the UN’s format')).toBeTruthy();
    // The list as it now stands, not as it was before.
    expect(within(dialog()).getByText('The file replaced every entry on the list.')).toBeTruthy();
    expect(within(dialog()).queryByText(/1 234 entries/)).toBeNull();
    expect(within(dialog()).getByText('1 300')).toBeTruthy();
    expect(within(dialog()).getByText('70')).toBeTruthy();
    expect(within(dialog()).getByText('25 Nov 2026')).toBeTruthy();
    expect(within(dialog()).getByText(/Skipped rows had no name/)).toBeTruthy();
    expect(button('Screen everyone against this list now')).toBeTruthy();

    fireEvent.click(within(dialog()).getAllByRole('button', { name: 'Close' })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows why a file was refused, and starts over when one is chosen again', async () => {
    api.uploadList.mockRejectedValue(new Error('No names were found in the file'));
    await setup();
    click('Upload new version of UN Security Council list');
    chooseFile();
    click('Replace the list');
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'No names were found in the file',
    );
    // Corrected and saved under its old name, the file can be chosen again.
    const field = within(dialog()).getByLabelText<HTMLInputElement>('List file');
    const emptied = vi.spyOn(field, 'value', 'set');
    fireEvent.click(field);
    expect(emptied).toHaveBeenCalledWith('');
    click('Replace the list');
    expect(within(dialog()).getByRole('alert').textContent).toBe('Choose the file to upload.');
  });

  it('screens everyone in batches of up to 50 and sums the result', async () => {
    people = makePeople(450);
    api.uploadList.mockResolvedValue({ ...uploaded, skipped: 0 });
    api.screenBatch.mockImplementation(async (_listId, subjects) => ({
      screened: subjects.length,
      alerts: 1,
    }));
    await setup();
    click('Upload new version of UN Security Council list');
    chooseFile();
    click('Replace the list');
    await screen.findByRole('heading', { name: 'UN Security Council list replaced' });
    expect(screen.getByText(/Checks all 450 clients and staff members/)).toBeTruthy();

    click('Screen everyone against this list now');
    expect(
      await screen.findByText('450 people screened against UN Security Council list.'),
    ).toBeTruthy();
    expect(screen.getByText(/9 possible matches raised/)).toBeTruthy();
    expect(api.screenBatch.mock.calls.map(([id, s]) => [id, s.length])).toEqual([
      ...Array.from({ length: 9 }, () => ['un', 50]),
    ]);
    // Clients carry what helps rule out namesakes; staff have neither.
    expect(api.screenBatch.mock.calls[0][1][0]).toEqual({
      id: 'c1',
      name: 'Client 1',
      dob: '1980-01-01',
      idNumber: '8001015009087',
    });
    expect(api.screenBatch.mock.calls.at(-1)![1].at(-1)).toEqual({ id: 's1', name: 'Sam Staff' });
  });

  it('screens companies, trusts and the people behind them with everyone else', async () => {
    people = makePeople(3);
    api.entities.mockResolvedValue([
      completeCompany({
        relatedPersons: [
          // Already screened as a client: not screened a second time.
          makeRelated({ id: 'p1', fullName: 'Client 1', linkedKind: 'individual', linkedId: 'c1' }),
          makeRelated({ id: 'p2', fullName: 'Bongi Khumalo', roles: ['director'] }),
        ],
      }),
      makeEntity({ id: 'gone', name: 'Gone Ltd', status: 'ended' }),
    ]);
    api.screenBatch.mockImplementation(async (_listId, subjects) => ({
      screened: subjects.length,
      alerts: 0,
    }));
    await setup();
    click('Screen everyone against UN Security Council list');
    expect(
      await screen.findByText(
        /Checks all 3 clients and staff members, and 2 companies, trusts and people behind them,/,
      ),
    ).toBeTruthy();
    click('Screen everyone against this list now');
    expect(
      await screen.findByText('5 people screened against UN Security Council list.'),
    ).toBeTruthy();
    const sent = api.screenBatch.mock.calls[0][1];
    expect(sent.slice(-2)).toEqual([
      { id: 'e1', name: 'Acme Trading (Pty) Ltd', aliases: ['Acme'] },
      {
        id: 'e1~p2',
        name: 'Bongi Khumalo',
        label: 'Bongi Khumalo (director of Acme Trading (Pty) Ltd)',
      },
    ]);
    // The run is opened for the whole population, which is what the server checks it against.
    expect(api.startScreeningRun).toHaveBeenCalledWith('un', 5);
  });

  it('will not screen when the company and trust records did not load', async () => {
    api.entities.mockRejectedValue(new Error('boom'));
    await setup();
    click('Screen everyone against UN Security Council list');
    expect(
      await screen.findByText(/The company and trust records could not be loaded/),
    ).toBeTruthy();
    expect(
      (
        screen.getByRole('button', {
          name: 'Screen everyone against this list now',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it('shows progress, stops after the current batch and can carry on', async () => {
    people = makePeople(450);
    const first = deferred<{ screened: number; alerts: number }>();
    api.screenBatch.mockReturnValueOnce(first.promise);
    await setup();
    click('Screen everyone against UN Security Council list');
    expect(
      within(dialog()).getByRole('heading', {
        name: 'Screen everyone against UN Security Council list',
      }),
    ).toBeTruthy();
    click('Screen everyone against this list now');
    expect(await screen.findByText('Screening 0 of 450 people')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByText(/0 possible matches so far/)).toBeTruthy();

    click('Stop');
    first.resolve({ screened: 200, alerts: 0 });
    expect(await screen.findByText('Stopped. 200 of 450 people were screened.')).toBeTruthy();
    expect(screen.getByText('No new possible matches.')).toBeTruthy();
    expect(api.screenBatch).toHaveBeenCalledTimes(1);

    api.screenBatch.mockResolvedValue({ screened: 200, alerts: 0 });
    click('Carry on');
    await waitFor(() => expect(api.screenBatch).toHaveBeenCalledTimes(4));
  });

  it('says where screening stopped when a batch fails, and can run again', async () => {
    api.screenBatch.mockRejectedValueOnce(new Error('Timed out'));
    await setup();
    click('Screen everyone against UN Security Council list');
    click('Screen everyone against this list now');
    const alert = await within(dialog()).findByRole('alert');
    expect(alert.textContent).toContain('Screening stopped after 0 of 3 people.');
    expect(alert.textContent).toContain('Timed out It is safe to run again');

    api.screenBatch.mockResolvedValue({ screened: 3, alerts: 0 });
    click('Run again');
    expect(
      await screen.findByText('3 people screened against UN Security Council list.'),
    ).toBeTruthy();
  });

  it('cannot screen while people are loading or when there is nobody', async () => {
    people = [];
    peopleLoading = true;
    await setup();
    click('Screen everyone against UN Security Council list');
    expect(button('Screen everyone against this list now')).toHaveProperty('disabled', true);
    expect(screen.getByText('Loading clients, staff, companies and trusts.')).toBeTruthy();
    fireEvent.click(within(dialog()).getAllByRole('button', { name: 'Close' })[0]);

    peopleLoading = false;
    click('Screen everyone against UN Security Council list');
    expect(screen.getByText('There is nobody to screen yet.')).toBeTruthy();
  });
});

describe('ListsPage: possible matches', () => {
  const decided = makeAlert({
    id: 'a2',
    subjectId: 's1',
    subjectName: 'Sam Staff',
    listType: 'pep',
    listName: 'Commercial PEP list',
    entryName: 'Samuel Staff',
    status: 'cleared',
    reason: 'Different date of birth',
    decidedBy: 'Shawn Francisco',
    updatedAt: '2026-11-22T08:00:00.000Z',
  });

  it('says when nothing is waiting', async () => {
    await setup();
    expect(screen.getByText('No possible matches waiting')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Decided matches/ })).toBeNull();
  });

  it('shows open matches and opens the person’s record', async () => {
    people = [...makePeople(1), ...makePeople(2).slice(1)];
    const pages = await setup(
      [UN],
      [makeAlert(), { ...decided, id: 'a3', status: 'open', score: 77, details: '' }],
    );
    expect(screen.getByText('91% similar')).toBeTruthy();
    expect(screen.getByText('Thandiwe Nkosi')).toBeTruthy();
    expect(screen.getByText('Listed 2019')).toBeTruthy();
    expect(screen.getAllByText('Raised 21 Nov 2026')).toHaveLength(2);

    click('Thandi Nkosi');
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'individual', id: 'c1' });
    click('Sam Staff');
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'staff', id: 's1' });
  });

  it('clears a match only with a reason', async () => {
    api.decideAlert.mockResolvedValue(makeAlert({ status: 'cleared' }));
    await setup([UN], [makeAlert()]);
    click('Not the same person: Thandi Nkosi');
    expect(
      within(dialog()).getByRole('heading', { name: 'Thandi Nkosi is not the same person?' }),
    ).toBeTruthy();
    expect(within(dialog()).queryByText('What to do next')).toBeNull();

    click('Record as not the same person');
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('Give a reason.');
    expect(api.decideAlert).not.toHaveBeenCalled();

    type(within(dialog()).getByLabelText('Reason'), '  Born 1962, ours 1980  ');
    click('Record as not the same person');
    await waitFor(() =>
      expect(api.decideAlert).toHaveBeenCalledWith('a1', 'cleared', 'Born 1962, ours 1980'),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Recorded as not the same person'),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says what to do next when a sanctions match is confirmed', async () => {
    api.decideAlert.mockResolvedValue(makeAlert({ status: 'confirmed' }));
    await setup([UN], [makeAlert()]);
    click('Confirmed match: Thandi Nkosi');
    const d = within(dialog());
    expect(d.getByRole('heading', { name: 'Confirm Thandi Nkosi as a match?' })).toBeTruthy();
    expect(d.getByText('What to do next')).toBeTruthy();
    expect(d.getByText('Freeze any money or property you hold for this person.')).toBeTruthy();
    expect(d.getByText(/^Do not deal with them/)).toBeTruthy();
    expect(
      d.getByText(/^Report to the Financial Intelligence Centre within 5 business/),
    ).toBeTruthy();
    expect(d.getByText(/^Do not tell the person/)).toBeTruthy();
    expect(d.getByText(/It does not do any of these for you/)).toBeTruthy();

    type(d.getByLabelText('Reason'), 'Same ID number');
    click('Confirm the match');
    await waitFor(() =>
      expect(api.decideAlert).toHaveBeenCalledWith('a1', 'confirmed', 'Same ID number'),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Match confirmed and recorded'));
  });

  it('gives different next steps for a politically exposed person, and shows a refusal', async () => {
    api.decideAlert.mockRejectedValue(new Error('Already decided'));
    await setup([UN], [makeAlert({ listType: 'pep' })]);
    click('Confirmed match: Thandi Nkosi');
    expect(
      within(dialog()).getByText(/Senior management must approve the relationship/),
    ).toBeTruthy();
    expect(within(dialog()).queryByText(/^Freeze/)).toBeNull();
    type(within(dialog()).getByLabelText('Reason'), 'Holds office');
    click('Confirm the match');
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('Already decided');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps decided matches collapsed until asked', async () => {
    await setup(
      [UN],
      [decided, makeAlert({ id: 'a4', status: 'confirmed', reason: '', decidedBy: '' })],
    );
    expect(screen.queryByText('Different date of birth')).toBeNull();
    const toggle = button('Decided matches (2)');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByText('Different date of birth')).toBeTruthy();
    expect(screen.getByText('Decided by Shawn Francisco on 22 Nov 2026')).toBeTruthy();
    expect(screen.getByText('Samuel Staff on Commercial PEP list, 91% similar')).toBeTruthy();
    expect(screen.getByText('No reason recorded')).toBeTruthy();
    expect(screen.getByText(/Decided by someone on/)).toBeTruthy();
    expect(screen.getAllByText('Confirmed match')).toHaveLength(1);
    fireEvent.click(toggle);
    expect(screen.queryByText('Different date of birth')).toBeNull();
  });
});
