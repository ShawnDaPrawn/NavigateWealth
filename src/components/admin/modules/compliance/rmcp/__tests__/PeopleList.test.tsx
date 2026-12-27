import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { complianceApi } from '../../api';
import type { Person } from '../../subjects';
import { PeopleList } from '../PeopleList';
import { liveConfig, person, record, report, staffPerson, staffReport } from './b2Fixtures';
import { renderScreen, spyPages } from './b2Harness';

let allowed: string[] = [];
let people: Person[] = [];
let clientsFailed = false;
let staffFailed = false;
let peopleLoading = false;

vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    isSuperAdmin: false,
    canDo: (_module: string, capability: string) => allowed.includes(capability),
  }),
}));
vi.mock('../../subjects', () => ({
  usePeople: () => ({
    people,
    byId: new Map(people.map((p) => [p.id, p])),
    staffName: (id: string) => people.find((p) => p.id === id)?.name ?? '',
    isLoading: peopleLoading,
    clientsFailed,
    staffFailed,
  }),
}));
vi.mock('../StartReportDialog', () => ({
  StartReportDialog: ({
    open,
    preset,
    onOpenChange,
  }: {
    open: boolean;
    preset?: Person;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog">
        Start a report for {preset?.name}
        <button type="button" onClick={() => onOpenChange(false)}>
          Close dialog
        </button>
      </div>
    ) : null,
}));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: { rmcp: vi.fn(), reports: vi.fn(), subjects: vi.fn(), entities: vi.fn() },
  };
});

const api = vi.mocked(complianceApi);

function show() {
  const pages = spyPages();
  renderScreen(<PeopleList pages={pages} />);
  return pages;
}

const stat = (label: string) =>
  screen.getAllByRole('button').find((b) => b.querySelector('.k')?.textContent === label)!;
const statValue = (label: string) => stat(label).querySelector('.v')?.textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-29T10:00:00'));
  vi.clearAllMocks();
  allowed = ['view', 'create'];
  clientsFailed = false;
  staffFailed = false;
  peopleLoading = false;
  people = [
    person(),
    person({
      id: 'c2',
      name: 'Bongani Zulu',
      email: 'bongani@example.com',
      idNumber: '7505055009081',
      adviserId: '',
    }),
    person({
      id: 'c3',
      name: 'Carol Smith',
      email: 'carol@example.com',
      idNumber: '',
      adviserId: 's1',
    }),
    staffPerson(),
  ];
  api.rmcp.mockResolvedValue({ live: liveConfig(), draft: null, versions: [] });
  api.entities.mockResolvedValue([]);
  api.reports.mockResolvedValue([
    report(),
    report({
      id: 'r3',
      number: 'RR-2026-0044',
      subjectId: 'c3',
      subjectName: 'Carol Smith',
      band: 'low',
      scoreBand: 'low',
      manualBand: '',
      score: 12,
      nextReviewOn: '2026-12-10',
    }),
    staffReport({ id: 'r9', status: 'draft', band: null, score: null, finalisedAt: '' }),
  ]);
  api.subjects.mockResolvedValue([
    record({ closeMonitoring: true }),
    record({ subjectId: 'c3', endedAt: '2026-11-25T08:00:00Z', endedReason: 'Other: left' }),
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('PeopleList', () => {
  it('lists clients with their rating, review date and progress', async () => {
    const pages = show();
    const row = (await screen.findByText('Thandi Nkosi')).closest('tr')!;
    expect(within(row).getAllByText('High').length).toBeGreaterThan(0);
    expect(within(row).getByText('Score 41')).toBeTruthy();
    expect(within(row).getByText(/Adviser: Tebogo Sithole/)).toBeTruthy();
    expect(within(row).getAllByText(/20 Nov 2026/).length).toBeGreaterThan(0);
    expect(within(row).getAllByText('21 Nov 2027').length).toBeGreaterThan(0);
    expect(within(row).getAllByText(/of \d+/).length).toBeGreaterThan(0);
    expect(within(row).getAllByText('Close monitoring').length).toBeGreaterThan(0);

    expect(screen.getByText('Bongani Zulu')).toBeTruthy();
    expect(screen.queryByText('Staff · Financial adviser')).toBeNull();
    expect(screen.getByText('3 of 3')).toBeTruthy();

    expect(statValue('Not rated')).toBe('1');
    expect(statValue('Low')).toBe('1');
    expect(statValue('High')).toBe('1');
    expect(statValue('Review due in 30 days')).toBe('1');
    expect(statValue('Relationship ended')).toBe('1');

    fireEvent.click(row);
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'individual', id: 'c1' });
  });

  it('filters by a figure and by the search box', async () => {
    show();
    await screen.findByText('Thandi Nkosi');
    fireEvent.click(stat('Not rated'));
    expect(screen.queryByText('Thandi Nkosi')).toBeNull();
    expect(screen.getByText('Bongani Zulu')).toBeTruthy();
    expect(screen.getByText('1 of 3')).toBeTruthy();
    fireEvent.click(stat('Not rated'));
    expect(screen.getByText('Thandi Nkosi')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search people'), { target: { value: '750505' } });
    expect(screen.queryByText('Thandi Nkosi')).toBeNull();
    expect(screen.getByText('Bongani Zulu')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search people'), { target: { value: 'nobody' } });
    expect(screen.getByText('No one matches')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(screen.getByText('Thandi Nkosi')).toBeTruthy();
  });

  it('switches between clients, staff and everyone', async () => {
    const pages = show();
    await screen.findByText('Thandi Nkosi');
    fireEvent.click(screen.getByRole('button', { name: 'Staff' }));
    expect(screen.queryByText('Thandi Nkosi')).toBeNull();
    const row = screen.getByText('Tebogo Sithole').closest('tr')!;
    expect(within(row).getByText('Staff · Financial adviser')).toBeTruthy();
    expect(within(row).getAllByText('Draft open').length).toBeGreaterThan(0);
    fireEvent.click(within(row).getByRole('button', { name: /Open the report in progress/ }));
    expect(pages.openReport).toHaveBeenCalledWith('r9');
    expect(pages.openSubject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('4 of 4')).toBeTruthy();
  });

  it('starts a report from a row', async () => {
    const pages = show();
    await screen.findByText('Bongani Zulu');
    fireEvent.click(screen.getByRole('button', { name: 'Start a report for Bongani Zulu' }));
    expect(screen.getByRole('dialog').textContent).toContain('Start a report for Bongani Zulu');
    expect(pages.openSubject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Nobody starts a report for a relationship that has ended.
    expect(screen.queryByRole('button', { name: 'Start a report for Carol Smith' })).toBeNull();
  });

  it('hides the start action without permission to create', async () => {
    allowed = ['view'];
    show();
    await screen.findByText('Bongani Zulu');
    expect(screen.queryByRole('button', { name: /Start a report for/ })).toBeNull();
  });

  it('holds reports back until the RMCP is approved', async () => {
    api.rmcp.mockResolvedValue({ live: null, draft: liveConfig(), versions: [] });
    const pages = show();
    await screen.findByText('Bongani Zulu');
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Start a report for Bongani Zulu',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open the configuration' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
  });

  it('says so when there is nobody of a kind', async () => {
    people = [person()];
    show();
    await screen.findByText('Thandi Nkosi');
    fireEvent.click(screen.getByRole('button', { name: 'Staff' }));
    expect(screen.getByText('No one here yet')).toBeTruthy();
    expect(screen.getByText(/added in Personnel/)).toBeTruthy();
  });

  it('says so when the client and staff lists did not load', async () => {
    people = [];
    clientsFailed = true;
    staffFailed = true;
    show();
    expect(
      await screen.findByText('The client and staff records could not be loaded'),
    ).toBeTruthy();
  });

  it('never says there are no clients when only the client list did not load', async () => {
    people = [staffPerson()];
    clientsFailed = true;
    show();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The client records could not be loaded, so they are missing from this list.',
    );
    expect(screen.getByText('The client records could not be loaded')).toBeTruthy();
    expect(screen.queryByText('No one here yet')).toBeNull();
    // The staff did load, and stay usable.
    fireEvent.click(screen.getByRole('button', { name: 'Staff' }));
    expect(screen.getByText(staffPerson().name)).toBeTruthy();
  });

  it('shows a loading state, then a retry when the ratings fail', async () => {
    peopleLoading = true;
    const first = renderScreen(<PeopleList pages={spyPages()} />);
    expect(screen.getByRole('status', { name: 'Loading the people' })).toBeTruthy();
    first.unmount();

    peopleLoading = false;
    api.reports.mockRejectedValue(new Error('down'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.reports.mock.calls.length).toBeGreaterThan(1));
  });
});
