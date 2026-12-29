import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { RiskReport } from '../../../../../../shared/compliance';
import { complianceApi, type RmcpState } from '../../api';
import { ReportsList } from '../ReportsList';
import {
  allAnswers,
  liveConfig,
  makePages,
  makePerson,
  makeReport,
  renderScreen,
} from './reportFixtures';

let allowed: string[] = [];

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    isSuperAdmin: false,
    canDo: (_module: string, capability: string) => allowed.includes(capability),
  }),
}));
vi.mock('../../../../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../subjects', () => ({
  usePeople: () => {
    const people = [
      makePerson(),
      makePerson({ id: 's1', kind: 'staff', name: 'Sam Staff', roleLabel: 'Paraplanner' }),
    ];
    return {
      people,
      byId: new Map(people.map((p) => [p.id, p])),
      staffName: () => '',
      isLoading: false,
    };
  },
}));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      reports: vi.fn(),
      rmcp: vi.fn(),
      deleteReport: vi.fn(),
      createReport: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);

const reports: RiskReport[] = [
  makeReport({ id: 'r1', number: 'RR-2026-0001', step: 1, answers: allAnswers() }),
  makeReport({
    id: 'r2',
    number: 'RR-2026-0002',
    subjectId: 's1',
    subjectKind: 'staff',
    subjectName: 'Sam Staff',
    status: 'finalised',
    band: 'medium',
    scoreBand: 'medium',
    score: 41,
    createdBy: 'u2',
    createdByName: 'Someone Else',
    reason: 'Staff onboarding',
    nextReviewOn: '2028-11-21',
  }),
  makeReport({
    id: 'r3',
    number: 'RR-2026-0003',
    subjectId: 'c3',
    subjectName: 'Pieter Botha',
    status: 'awaiting_approval',
    band: 'high',
    score: 72,
    createdBy: 'u2',
  }),
];

const rmcpState = (live = true): RmcpState => ({
  live: live ? liveConfig() : null,
  draft: live ? null : { ...liveConfig(), status: 'draft' },
  versions: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit', 'delete'];
  api.reports.mockResolvedValue(reports);
  api.rmcp.mockResolvedValue(rmcpState());
  api.deleteReport.mockResolvedValue({ ok: true });
});

const rowFor = async (name: string) =>
  (await screen.findByRole('button', { name: new RegExp(name) })).closest('tr')!;

describe('ReportsList', () => {
  it('lists every report with its status, rating, step and dates', async () => {
    renderScreen(<ReportsList pages={makePages()} />);

    const draft = within(await rowFor('Thandi Nkosi'));
    expect(draft.getAllByText('RR-2026-0001').length).toBeGreaterThan(0);
    expect(draft.getAllByText('In progress').length).toBeGreaterThan(0);
    expect(draft.getAllByText('Step 2 of 5: Identity').length).toBeGreaterThan(0);
    // A draft's rating comes from its answers under the live RMCP and is marked provisional.
    expect(draft.getAllByText('Low').length).toBeGreaterThan(0);
    expect(draft.getAllByText('Provisional').length).toBeGreaterThan(0);
    expect(draft.getByText('Started by Shawn Francisco')).toBeDefined();

    const staff = within(await rowFor('Sam Staff'));
    expect(staff.getByText('Paraplanner')).toBeDefined();
    expect(staff.getAllByText('Finalised').length).toBeGreaterThan(0);
    expect(staff.getAllByText('Medium').length).toBeGreaterThan(0);
    expect(staff.queryByText('Provisional')).toBeNull();
    expect(staff.getByText('41')).toBeDefined();
    expect(staff.getAllByText(/21 Nov 2028/).length).toBeGreaterThan(0);

    expect(screen.getByText('Showing 3 of 3')).toBeDefined();
  });

  it('tells a report that was sent back from a draft nobody has seen', async () => {
    api.reports.mockResolvedValue([
      makeReport({
        id: 'rb',
        number: 'RR-2026-0007',
        subjectName: 'Thandi Nkosi',
        step: 4,
        history: [
          { at: '2026-11-21T10:00:00Z', by: 'Shawn Francisco', what: 'Sent back: Address missing' },
        ],
      }),
    ]);
    renderScreen(<ReportsList pages={makePages()} />);
    const row = within(await rowFor('Thandi Nkosi'));
    expect(row.getAllByText('Sent back by Shawn Francisco').length).toBeGreaterThan(0);
    expect(row.queryByText(/^Step 5 of 5/)).toBeNull();
  });

  it('filters by the figures at the top, by search, account type, rating and "mine"', async () => {
    renderScreen(<ReportsList pages={makePages()} />);
    await rowFor('Thandi Nkosi');

    fireEvent.click(screen.getByRole('button', { name: /Awaiting approval/ }));
    expect(screen.queryByRole('button', { name: /Thandi Nkosi/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Pieter Botha/ })).toBeDefined();
    expect(screen.getByText('Showing 1 of 3')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('Showing 3 of 3')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Search reports'), { target: { value: '0002' } });
    expect(screen.getByRole('button', { name: /Sam Staff/ })).toBeDefined();
    expect(screen.queryByRole('button', { name: /Pieter Botha/ })).toBeNull();

    fireEvent.change(screen.getByLabelText('Search reports'), { target: { value: 'nobody' } });
    expect(screen.getByText('No reports match')).toBeDefined();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);

    fireEvent.click(screen.getByRole('button', { name: 'Started by me' }));
    expect(screen.getByText('Showing 1 of 3')).toBeDefined();
    expect(screen.getByRole('button', { name: /Thandi Nkosi/ })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Started by me' }));

    fireEvent.keyDown(screen.getByRole('button', { name: '+ Account type' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Staff' }));
    expect(screen.getByText('Showing 1 of 3')).toBeDefined();
    expect(screen.getByRole('button', { name: /Sam Staff/ })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    fireEvent.keyDown(screen.getByRole('button', { name: '+ Rating' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'High' }));
    expect(screen.getByRole('button', { name: /Pieter Botha/ })).toBeDefined();
    expect(screen.getByText('Showing 1 of 3')).toBeDefined();
  });

  it('opens a report from its row', async () => {
    const pages = makePages();
    renderScreen(<ReportsList pages={pages} />);
    fireEvent.click(await rowFor('Sam Staff'));
    expect(pages.openReport).toHaveBeenCalledWith('r2');
    fireEvent.click(screen.getByRole('button', { name: /Thandi Nkosi/ }));
    expect(pages.openReport).toHaveBeenCalledWith('r1');
  });

  it('deletes a draft after asking, and only offers it on drafts', async () => {
    renderScreen(<ReportsList pages={makePages()} />);
    await rowFor('Thandi Nkosi');

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for RR-2026-0002' }), {
      key: 'Enter',
    });
    expect(await screen.findByRole('menuitem', { name: 'Open' })).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: /Delete draft/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for RR-2026-0001' }), {
      key: 'Enter',
    });
    expect(await screen.findByRole('menuitem', { name: 'Continue' })).toBeDefined();
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete draft/ }));

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Delete draft RR-2026-0001?')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }));

    await waitFor(() => expect(api.deleteReport.mock.calls[0]?.[0]).toBe('r1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Draft RR-2026-0001 deleted'));
  });

  it('reports a failed delete', async () => {
    api.deleteReport.mockRejectedValue(
      new Error('This report is finalised and cannot be changed.'),
    );
    renderScreen(<ReportsList pages={makePages()} />);
    await rowFor('Thandi Nkosi');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for RR-2026-0001' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: /Delete draft/ }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete draft' }),
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('This report is finalised and cannot be changed.'),
    );
  });

  it('hides creating and deleting from someone who may only look', async () => {
    allowed = ['view'];
    renderScreen(<ReportsList pages={makePages()} />);
    await rowFor('Thandi Nkosi');
    expect(screen.queryByRole('button', { name: 'Start a report' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for RR-2026-0001' }), {
      key: 'Enter',
    });
    expect(await screen.findByRole('menuitem', { name: 'Continue' })).toBeDefined();
    expect(screen.queryByRole('menuitem', { name: /Delete draft/ })).toBeNull();
  });

  it('explains why a report cannot start before the RMCP is approved', async () => {
    api.rmcp.mockResolvedValue(rmcpState(false));
    const pages = makePages();
    renderScreen(<ReportsList pages={pages} />);
    await rowFor('Thandi Nkosi');

    const start = await screen.findByRole('button', { name: 'Start a report' });
    await waitFor(() => expect(screen.getByText(/no version has been approved/)).toBeDefined());
    expect((start as HTMLButtonElement).disabled).toBe(true);
    // With no live RMCP a draft has no provisional rating.
    expect(within(await rowFor('Thandi Nkosi')).getAllByText('Not rated').length).toBeGreaterThan(
      0,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open the configuration' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
  });

  it('shows an empty state and opens the start dialog from it', async () => {
    api.reports.mockResolvedValue([]);
    renderScreen(<ReportsList pages={makePages()} />);
    expect(await screen.findByText('No risk reports yet')).toBeDefined();
    await waitFor(() =>
      expect(
        (screen.getAllByRole('button', { name: 'Start a report' })[0] as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Start a report' })[0]);
    expect(await screen.findByRole('dialog', { name: 'Start a risk report' })).toBeDefined();
  });

  it('offers to try again when the reports do not load', async () => {
    api.reports.mockRejectedValue(new Error('offline'));
    renderScreen(<ReportsList pages={makePages()} />);
    expect(await screen.findByText('The reports could not be loaded.')).toBeDefined();
    api.reports.mockResolvedValue(reports);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /Thandi Nkosi/ })).toBeDefined();
  });
});
