/** Screening history on the Screening lists page, and the runs the browser records. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { NightlyHeartbeat, RescreenRun } from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import type { Person } from '../../subjects';
import { ListsPage } from '../ListsPage';
import { listScreening, nightlyLines, startedBy } from '../lists/nightly';
import {
  click,
  liveState,
  makeList,
  makePages,
  makePeople,
  peopleResult,
  renderScreen,
} from './ConfigHarness';

let people: Person[] = [];

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({ isSuperAdmin: false, canDo: () => true }),
}));
let failed = {};
vi.mock('../../subjects', () => ({
  usePeople: () => ({ ...peopleResult(people), ...failed }),
}));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      entities: vi.fn(),
      lists: vi.fn(),
      screenBatch: vi.fn(),
      screeningHistory: vi.fn(),
      startScreeningRun: vi.fn(),
      finishScreeningRun: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);

function run(over: Partial<RescreenRun> = {}): RescreenRun {
  return {
    id: 'run-1',
    listId: 'un',
    listName: 'UN Security Council list',
    versionDate: '2026-11-20',
    versionKey: 'k1',
    startedAt: '2026-11-20T23:30:00.000Z',
    finishedAt: '2026-11-20T23:30:09.000Z',
    status: 'completed',
    screened: 412,
    total: 412,
    alerts: 2,
    trigger: 'scheduled',
    startedBy: 'Scheduled',
    ...over,
  };
}

const UN = makeList();
const PEP = makeList({ id: 'pep', name: 'Commercial PEP list', type: 'pep', required: false });
const TFS = makeList({ id: 'tfs', name: 'Targeted sanctions list', versionKey: 'k9' });
const WATCH = makeList({
  id: 'watch',
  name: 'Internal watchlist',
  type: 'internal',
  required: false,
  editable: true,
  versionDate: '',
  entries: 0,
});

async function setup(runs: RescreenRun[]) {
  api.lists.mockResolvedValue({ lists: [UN, PEP, TFS, WATCH], alerts: [] });
  api.screeningHistory.mockResolvedValue({ runs, nightly: null });
  renderScreen(<ListsPage pages={makePages()} />);
  await screen.findByRole('heading', { name: 'Screening history' });
}

const row = (name: string) => screen.findByLabelText(`Screening history of ${name}`);

beforeEach(() => {
  vi.clearAllMocks();
  people = makePeople(3);
  failed = {};
  api.rmcp.mockResolvedValue(liveState());
  api.entities.mockResolvedValue([]);
});

describe('Screening history', () => {
  it('says for each list when everyone was last screened, against which version and by whom', async () => {
    await setup([
      run(),
      run({
        id: 'run-2',
        listId: 'pep',
        trigger: 'manual',
        startedBy: 'Shawn Francisco',
        screened: 400,
        total: 400,
        alerts: 0,
      }),
    ]);
    const un = await row('UN Security Council list');
    expect(within(un).getByText('Everyone screened')).toBeTruthy();
    expect(un.textContent).toContain('against the version of 20 Nov 2026');
    expect(un.textContent).toContain('412 people, 2 possible matches raised.');
    expect(un.textContent).toContain('By: Scheduled.');
    const pep = await row('Commercial PEP list');
    expect(pep.textContent).toContain('400 people, 0 possible matches raised.');
    expect(pep.textContent).toContain('By: Shawn Francisco.');
  });

  it('says plainly when the current version has not been screened', async () => {
    await setup([
      // An earlier version of the same list was screened; the current one was not.
      run({ id: 'old', listId: 'tfs', versionKey: 'k8', versionDate: '2026-10-01', screened: 390 }),
      // The current version of the PEP list is part-way.
      run({
        id: 'part',
        listId: 'pep',
        status: 'running',
        finishedAt: '',
        screened: 150,
        total: 1400,
      }),
      // A stopped run does not count as everyone screened.
      run({ id: 'stopped', status: 'stopped', screened: 20 }),
    ]);
    const tfs = await row('Targeted sanctions list');
    expect(within(tfs).getByText('Current version not screened')).toBeTruthy();
    expect(tfs.textContent).toContain(
      'Nobody has screened everyone against the current version (20 Nov 2026) yet.',
    );
    expect(tfs.textContent).toContain('against the earlier version of 1 Oct 2026, 390 people');

    const pep = await row('Commercial PEP list');
    expect(within(pep).getByText('Screening in progress')).toBeTruthy();
    expect(pep.textContent).toContain('In progress: 150 of 1 400 people so far. By: Scheduled.');

    const un = await row('UN Security Council list');
    expect(within(un).getByText('Current version not screened')).toBeTruthy();

    const watch = await row('Internal watchlist');
    expect(within(watch).getByText('Nothing to screen against')).toBeTruthy();
  });

  it('offers to try again when the history does not load', async () => {
    api.lists.mockResolvedValue({ lists: [UN], alerts: [] });
    api.screeningHistory.mockRejectedValue(new Error('offline'));
    renderScreen(<ListsPage pages={makePages()} />);
    const section = (await screen.findByRole('heading', { name: 'Screening history' })).closest(
      'section',
    )!;
    expect((await within(section).findByRole('alert')).textContent).toContain(
      'The screening history could not be loaded.',
    );
    api.screeningHistory.mockResolvedValue({ runs: [run()], nightly: null });
    click('Try again');
    expect((await row('UN Security Council list')).textContent).toContain('412 people');
  });
});

describe('a run started from the browser', () => {
  it('is opened before the first page, carried on each page and closed after the last', async () => {
    people = makePeople(120);
    api.startScreeningRun.mockResolvedValue(run({ id: 'manual-1', trigger: 'manual' }));
    api.finishScreeningRun.mockResolvedValue(run({ id: 'manual-1', trigger: 'manual' }));
    api.screenBatch.mockImplementation(async (_id, subjects) => ({
      screened: subjects.length,
      alerts: 0,
    }));
    await setup([]);
    click('Screen everyone against UN Security Council list');
    click('Screen everyone against this list now');
    expect(
      await screen.findByText('120 people screened against UN Security Council list.'),
    ).toBeTruthy();
    expect(api.startScreeningRun).toHaveBeenCalledWith('un', 120);
    expect(api.screenBatch.mock.calls.map((call) => call[2])).toEqual([
      'manual-1',
      'manual-1',
      'manual-1',
    ]);
    expect(api.finishScreeningRun).toHaveBeenCalledWith('manual-1', false);
    // The page reads the history again once the run is over.
    await waitFor(() => expect(api.screeningHistory.mock.calls.length).toBeGreaterThan(1));
  });

  it('is not offered while the client list is missing: they would be left out', async () => {
    people = makePeople(1);
    failed = { clientsFailed: true };
    await setup([]);
    click('Screen everyone against UN Security Council list');
    expect(
      screen.getByText(/The client records could not be loaded, so screening now would leave them/),
    ).toBeTruthy();
    const start = screen.getByRole('button', { name: 'Screen everyone against this list now' });
    expect((start as HTMLButtonElement).disabled).toBe(true);
  });

  it('closes the run as stopped when a page fails, and still screens when the history is down', async () => {
    api.startScreeningRun.mockResolvedValue(run({ id: 'manual-2', trigger: 'manual' }));
    api.finishScreeningRun.mockRejectedValue(new Error('offline'));
    api.screenBatch.mockRejectedValueOnce(new Error('Timed out'));
    await setup([]);
    click('Screen everyone against UN Security Council list');
    click('Screen everyone against this list now');
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toContain(
      'Timed out',
    );
    expect(api.finishScreeningRun).toHaveBeenCalledWith('manual-2', true);

    api.startScreeningRun.mockRejectedValue(new Error('offline'));
    api.screenBatch.mockResolvedValue({ screened: 3, alerts: 0 });
    click('Run again');
    expect(
      await screen.findByText('3 people screened against UN Security Council list.'),
    ).toBeTruthy();
    expect(api.screenBatch.mock.calls.at(-1)![2]).toBeUndefined();
    expect(api.finishScreeningRun).toHaveBeenCalledTimes(1);
  });
});

describe('nightly helpers', () => {
  const heartbeat = (summary: Partial<NightlyHeartbeat['summary']> = {}): NightlyHeartbeat => ({
    startedAt: '2026-11-29T23:30:00.000Z',
    finishedAt: '2026-11-29T23:30:03.000Z',
    trigger: 'Scheduled',
    errors: [],
    summary: {
      reviewDrafts: { created: 0, numbers: [], note: '' },
      rescreen: { screened: 0, alerts: 0, completed: [], remaining: [], note: '' },
      staleLists: [],
      digest: { sent: false, recipients: 0, note: '' },
      ...summary,
    },
  });

  it('describes a quiet night', () => {
    expect(nightlyLines(heartbeat())).toEqual([
      'No reviews were due.',
      'No list had changed, so nobody was screened again.',
      'No digest was sent.',
    ]);
  });

  it('describes a busy one, with the notes the server gave', () => {
    expect(
      nightlyLines(
        heartbeat({
          reviewDrafts: { created: 0, numbers: [], note: 'The RMCP has not been approved.' },
          rescreen: { screened: 0, alerts: 0, completed: [], remaining: [], note: 'Switched off.' },
          staleLists: [{ name: 'Sanctions list', state: 'empty', days: 0 }],
          digest: { sent: false, recipients: 0, note: 'Today’s digest has already been sent.' },
        }),
      ),
    ).toEqual([
      'The RMCP has not been approved.',
      'Switched off.',
      'Sanctions list has never been uploaded.',
      'Today’s digest has already been sent.',
    ]);
    expect(
      nightlyLines(
        heartbeat({
          rescreen: { screened: 1, alerts: 1, completed: ['A'], remaining: [], note: '' },
          digest: { sent: true, recipients: 1, note: '' },
        }),
      ).slice(1),
    ).toEqual(['1 person screened again, 1 possible match raised.', 'Digest emailed to 1 person.']);
  });

  it('reads where a list stands from its runs', () => {
    expect(listScreening(UN, [])).toEqual({ current: null, running: null, earlier: null });
    const done = run();
    expect(listScreening(UN, [run({ id: 'r', status: 'running' }), done]).current).toBe(done);
    expect(listScreening(UN, [run({ listId: 'other' })]).current).toBeNull();
    expect(startedBy(run({ trigger: 'manual', startedBy: '' }))).toBe('A staff member');
  });
});
