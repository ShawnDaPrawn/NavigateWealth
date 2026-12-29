import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { addMonths } from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import { today } from '../../format';
import {
  access,
  fakePages,
  obligationFixture,
  overviewFixture,
  renderScreen,
  reportFixture,
} from '../../registers/__tests__/harness';
import { OverviewTab } from '../OverviewTab';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  complianceApi: {
    overview: vi.fn(),
    reports: vi.fn(),
    lists: vi.fn(),
    screeningHistory: vi.fn(),
    obligations: vi.fn(),
    saveObligation: vi.fn(),
    deleteObligation: vi.fn(),
    fileReviews: vi.fn(),
    addFileReview: vi.fn(),
    saveFileChecks: vi.fn(),
    raiseConcern: vi.fn(),
  },
}));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (_module: string, capability: string) => access.caps.has(capability),
    isSuperAdmin: false,
  }),
}));
vi.mock('../../subjects', () => ({
  usePeople: () => ({
    people: [
      { id: 's1', kind: 'staff', name: 'Tebogo Sithole', roleLabel: 'Adviser', adviserId: '' },
      { id: 's2', kind: 'staff', name: 'Megan Jacobs', roleLabel: 'Staff', adviserId: '' },
      { id: 'c1', kind: 'individual', name: 'Elsa van Wyk', roleLabel: 'Client', adviserId: 's1' },
      { id: 'c2', kind: 'individual', name: 'Sipho Dlamini', roleLabel: 'Client', adviserId: 's1' },
      { id: 'c3', kind: 'individual', name: 'Other Client', roleLabel: 'Client', adviserId: 's2' },
    ],
    isLoading: false,
  }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const api = vi.mocked(complianceApi);
const CHECKS = ['Needs analysis on file', 'Record of advice issued'];

beforeEach(() => {
  vi.clearAllMocks();
  access.all();
  api.overview.mockResolvedValue(overviewFixture());
  api.reports.mockResolvedValue([]);
  api.lists.mockResolvedValue({ lists: [], alerts: [] });
  api.screeningHistory.mockResolvedValue({ runs: [], nightly: null });
  api.obligations.mockResolvedValue([]);
  api.fileReviews.mockResolvedValue({ reviews: [], checks: CHECKS });
  api.saveObligation.mockImplementation(async (o) => ({ ...o, id: o.id ?? 'new' }));
  api.deleteObligation.mockResolvedValue({ ok: true });
  api.addFileReview.mockImplementation(async (r) => ({
    ...r,
    id: 'fr1',
    createdBy: 'Me',
    createdAt: '2026-11-29T10:00:00Z',
  }));
  api.saveFileChecks.mockImplementation(async (checks) => checks);
  api.raiseConcern.mockResolvedValue({ ok: true });
});

describe('Overview: Today', () => {
  it('shows the all-clear state and the approved programme', async () => {
    const pages = fakePages();
    renderScreen(<OverviewTab pages={pages} />);
    expect(await screen.findByText('Nothing needs attention')).toBeDefined();
    expect(screen.getByText(/Version 1.2 is in force, approved 18 Aug 2026/)).toBeDefined();
    expect(screen.getByText('No client has a finalised risk report yet.')).toBeDefined();
    expect(screen.getByText('No report is half done.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Open configuration' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
  });

  it('lists what needs attention and opens where each is fixed', async () => {
    api.overview.mockResolvedValue(
      overviewFixture({
        rmcp: { liveVersion: '1.2', approvedAt: '2026-08-18', hasDraft: true },
        reports: { total: 4, drafts: 1, awaitingApproval: 1, stopped: 0, overdue: 0, dueSoon: 0 },
        ratings: { low: 6, medium: 3, high: 1, staff: 2 },
        openAlerts: 2,
        registerAttention: [{ registerId: 'complaints', name: 'Complaints', count: 1 }],
        lists: [
          { id: 'un', name: 'UN sanctions', versionDate: '', entries: 0, stale: true },
          { id: 'tfs', name: 'TFS list', versionDate: '2026-11-20', entries: 9, stale: false },
        ],
        obligations: {
          overdue: 1,
          upcoming: [obligationFixture({ id: 'o9', name: 'Pay levies', nextDue: '2099-01-01' })],
        },
      }),
    );
    api.reports.mockResolvedValue([
      reportFixture({ id: 'ra', status: 'awaiting_approval', subjectName: 'Nomvula Zulu' }),
      reportFixture({ id: 'rd', status: 'draft', subjectName: 'Draft Person', step: 2 }),
    ]);
    const pages = fakePages();
    renderScreen(<OverviewTab pages={pages} />);

    const attention = within(await screen.findByRole('region', { name: 'Needs attention' }));
    expect(await attention.findByText('Nomvula Zulu · prepared by Megan Jacobs')).toBeDefined();
    fireEvent.click(attention.getByRole('button', { name: 'Review report' }));
    expect(pages.openReport).toHaveBeenCalledWith('ra');
    fireEvent.click(attention.getByRole('button', { name: 'Review alerts' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('lists');
    fireEvent.click(attention.getByRole('button', { name: 'Upload list' }));
    expect(pages.openList).toHaveBeenCalledWith('un');
    fireEvent.click(attention.getByRole('button', { name: 'Open register' }));
    expect(pages.openRegister).toHaveBeenCalledWith('complaints');
    fireEvent.click(attention.getByRole('button', { name: 'Open obligations' }));
    expect(pages.openOverview).toHaveBeenCalledWith('obligations');

    expect(screen.getByText('Draft waiting')).toBeDefined();
    expect(screen.getByRole('img', { name: '6 low, 3 medium, 1 high' })).toBeDefined();
    expect(screen.getByText('2 staff members screened under FIC Directive 8.')).toBeDefined();
    expect(screen.getByText('Never uploaded')).toBeDefined();
    expect(screen.getByText('Current')).toBeDefined();
    expect(screen.getByText('Pay levies')).toBeDefined();

    const inProgress = within(screen.getByRole('region', { name: 'Reports in progress' }));
    fireEvent.click(inProgress.getByText('Draft Person'));
    expect(pages.openReport).toHaveBeenCalledWith('rd');
    expect(inProgress.getByText(/step 3 of 5: Screening/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Screening alerts/ }));
    fireEvent.click(screen.getByRole('button', { name: /Register entries to check/ }));
    expect(pages.openTab).toHaveBeenCalledWith('registers');
    fireEvent.click(screen.getByRole('button', { name: /Clients with a current rating/ }));
    expect(pages.openRmcp).toHaveBeenCalledWith('people');
    fireEvent.click(screen.getByRole('button', { name: 'All obligations' }));
    fireEvent.click(screen.getByRole('button', { name: 'Manage' }));
    fireEvent.click(screen.getByRole('button', { name: 'All reports' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review the draft' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
  });

  it('says how many of the rated clients are companies or trusts, and names an entity draft’s step', async () => {
    api.overview.mockResolvedValue(
      overviewFixture({ ratings: { low: 4, medium: 1, high: 0, staff: 1, entities: 2 } }),
    );
    api.reports.mockResolvedValue([
      reportFixture({
        id: 'rc',
        status: 'draft',
        subjectKind: 'company',
        subjectName: 'Acme Trading (Pty) Ltd',
        step: 1,
      }),
    ]);
    renderScreen(<OverviewTab pages={fakePages()} />);
    expect(
      await screen.findByText(
        'Includes 2 companies and trusts. 1 staff member screened under FIC Directive 8.',
      ),
    ).toBeDefined();
    expect(
      screen.getByText(/Includes 2 companies and trusts · 1 staff member screened/),
    ).toBeDefined();
    expect(screen.getByText(/step 2 of 5: Entity and people behind it/)).toBeDefined();
  });

  it('says the programme is not approved yet and links to the configuration', async () => {
    api.overview.mockResolvedValue(
      overviewFixture({ rmcp: { liveVersion: '', approvedAt: '', hasDraft: true } }),
    );
    const pages = fakePages();
    renderScreen(<OverviewTab pages={pages} />);
    expect(await screen.findByText('Not approved yet')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Review and approve' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
    fireEvent.click(screen.getByRole('button', { name: 'Open configuration' }));
  });

  it('offers the quick actions, and a concern can be raised by anyone', async () => {
    access.only('view');
    const pages = fakePages();
    renderScreen(<OverviewTab pages={pages} />);
    await screen.findByText('Nothing needs attention');
    expect(screen.queryByRole('button', { name: 'Start a risk report' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add a register entry' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Raise a concern' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/criminal offence \(FICA section 29\)/)).toBeDefined();
    expect(dialog.getByText('Something suspicious or unusual: 15 business days')).toBeDefined();
    expect(dialog.getByText('Cash of more than R49 999.99: 3 business days')).toBeDefined();

    fireEvent.click(dialog.getByRole('button', { name: 'Send to the compliance officer' }));
    expect(dialog.getByText('Say who it is about.')).toBeDefined();
    expect(dialog.getByText('Say what you saw.')).toBeDefined();
    expect(api.raiseConcern).not.toHaveBeenCalled();

    fireEvent.change(dialog.getByLabelText('Who is it about?'), {
      target: { value: ' A Client ' },
    });
    fireEvent.change(dialog.getByLabelText('What kind of concern?'), {
      target: { value: 'Cash over R49 999.99' },
    });
    fireEvent.change(dialog.getByLabelText('What did you see?'), {
      target: { value: 'R60 000 in notes' },
    });
    fireEvent.change(dialog.getByLabelText('When did you notice it?'), {
      target: { value: '2026-11-27' },
    });
    expect(dialog.getByText(/has 3 business days: until 2 Dec 2026/)).toBeDefined();
    fireEvent.click(dialog.getByRole('button', { name: 'Send to the compliance officer' }));
    await waitFor(() =>
      expect(api.raiseConcern).toHaveBeenCalledWith(
        {
          subject: 'A Client',
          type: 'Cash over R49 999.99',
          what: 'R60 000 in notes',
          found: '2026-11-27',
        },
        expect.anything(),
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows the quick actions to someone who can create', async () => {
    const pages = fakePages();
    renderScreen(<OverviewTab pages={pages} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a risk report' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('reports');
    fireEvent.click(screen.getByRole('button', { name: 'Add a register entry' }));
    expect(pages.openTab).toHaveBeenCalledWith('registers');
  });

  it('offers to try again when the overview does not load', async () => {
    api.overview.mockRejectedValue(new Error('down'));
    renderScreen(<OverviewTab pages={fakePages()} />);
    expect(await screen.findByText('The overview could not be loaded.')).toBeDefined();
    api.overview.mockResolvedValue(overviewFixture());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Nothing needs attention')).toBeDefined();
  });

  it('keeps the view in the address', async () => {
    renderScreen(<OverviewTab pages={fakePages()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Obligations' }));
    expect(screen.getByTestId('location').textContent).toContain('oview=obligations');
    expect(await screen.findByText('What we owe each regulator')).toBeDefined();
  });

  it('says whether the nightly job has run, and links to Automation', async () => {
    const pages = fakePages();
    const first = renderScreen(<OverviewTab pages={pages} />);
    expect(await screen.findByText(/The nightly job has not run yet\./)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Automation' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('automation');
    first.unmount();

    api.screeningHistory.mockResolvedValue({
      runs: [],
      nightly: {
        startedAt: '2026-11-28T23:30:00.000Z',
        finishedAt: '2026-11-28T23:30:04.000Z',
        trigger: 'Scheduled',
        errors: [],
        summary: {
          reviewDrafts: { created: 2, numbers: ['RR-2026-0008', 'RR-2026-0009'], note: '' },
          rescreen: { screened: 40, alerts: 1, completed: [], remaining: [], note: '' },
          staleLists: [],
          digest: { sent: true, recipients: 1, note: '' },
        },
      },
    });
    renderScreen(<OverviewTab pages={fakePages()} />);
    expect(
      await screen.findByText(/2 review drafts started: RR-2026-0008, RR-2026-0009\./),
    ).toBeDefined();
    expect(screen.getByText(/40 people screened again, 1 possible match raised\./)).toBeDefined();
  });
});

describe('Overview: Obligations', () => {
  const url = '/admin?module=compliance&oview=obligations';
  const rows = [
    obligationFixture({ id: 'a', name: 'Approve the RMCP', nextDue: '2020-01-01' }),
    obligationFixture({
      id: 'b',
      regulator: 'FSCA',
      name: 'Pay annual levies',
      frequency: 'On invoice',
      lastDone: '2026-03-01',
      evidence: 'Invoice 42',
    }),
    obligationFixture({
      id: 'c',
      regulator: 'Information Regulator',
      name: 'Review the PAIA manual',
      nextDue: '2099-06-01',
    }),
  ];

  it('groups duties by regulator with where each stands', async () => {
    api.obligations.mockResolvedValue(rows);
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    const fic = within(
      await screen.findByRole('region', { name: 'Financial Intelligence Centre' }),
    );
    expect(fic.getByText('Approve the RMCP')).toBeDefined();
    expect(fic.getByText(/days overdue/)).toBeDefined();
    const fsca = within(screen.getByRole('region', { name: 'Financial Sector Conduct Authority' }));
    expect(fsca.getByText('No date set')).toBeDefined();
    expect(fsca.getByText('Last done 1 Mar 2026 · Evidence: Invoice 42')).toBeDefined();
    expect(screen.getByText('1 overdue')).toBeDefined();
    expect(screen.getByText('Next due 1 Jun 2099')).toBeDefined();
  });

  it('filters by regulator and by overdue', async () => {
    api.obligations.mockResolvedValue(rows);
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    await screen.findByText('Approve the RMCP');
    fireEvent.click(screen.getByRole('button', { name: 'FSCA' }));
    expect(screen.queryByText('Approve the RMCP')).toBeNull();
    expect(screen.getByText('Pay annual levies')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Overdue' }));
    expect(screen.getByText('No obligations match')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Approve the RMCP')).toBeDefined();
    expect(screen.queryByText('Pay annual levies')).toBeNull();
  });

  it('marks one done, suggesting the next date from how often it is due', async () => {
    api.obligations.mockResolvedValue(rows);
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark done: Approve the RMCP' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Suggested from “Every 12 months”.')).toBeDefined();
    expect((dialog.getByLabelText('Next due') as HTMLInputElement).value).toBe(
      addMonths(today(), 12),
    );
    fireEvent.change(dialog.getByLabelText('Evidence'), { target: { value: ' Board minute 7 ' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Mark done' }));
    await waitFor(() =>
      expect(api.saveObligation).toHaveBeenCalledWith(
        {
          ...rows[0],
          lastDone: today(),
          nextDue: addMonths(today(), 12),
          evidence: 'Board minute 7',
        },
        expect.anything(),
      ),
    );
    expect(toast.success).toHaveBeenCalled();
  });

  it('says when no next date can be worked out, and keeps a date typed by hand', async () => {
    api.obligations.mockResolvedValue(rows);
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark done: Pay annual levies' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/No date could be worked out/)).toBeDefined();
    fireEvent.change(dialog.getByLabelText('Next due'), { target: { value: '2027-04-01' } });
    fireEvent.change(dialog.getByLabelText('Date done'), { target: { value: '' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Mark done' }));
    expect(dialog.getByRole('alert').textContent).toBe('Choose the date it was done.');
    fireEvent.change(dialog.getByLabelText('Date done'), { target: { value: '2026-11-01' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Mark done' }));
    await waitFor(() =>
      expect(api.saveObligation).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b', lastDone: '2026-11-01', nextDue: '2027-04-01' }),
        expect.anything(),
      ),
    );
  });

  it('adds an obligation, asking for a description first', async () => {
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    expect(await screen.findByText('No obligations yet')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Add obligation' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Add obligation' }));
    expect(dialog.getByText('Describe the obligation.')).toBeDefined();
    fireEvent.change(dialog.getByLabelText('Obligation'), { target: { value: 'Submit returns' } });
    fireEvent.change(dialog.getByLabelText('Regulator'), { target: { value: 'FIC' } });
    fireEvent.change(dialog.getByLabelText('How often'), { target: { value: 'Every month' } });
    fireEvent.change(dialog.getByLabelText('Owner'), { target: { value: 'Compliance officer' } });
    fireEvent.change(dialog.getByLabelText('Next due'), { target: { value: '2027-01-31' } });
    fireEvent.change(dialog.getByLabelText('Last done'), { target: { value: '2026-10-31' } });
    fireEvent.change(dialog.getByLabelText('Evidence'), { target: { value: 'Ref 1' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Add obligation' }));
    await waitFor(() =>
      expect(api.saveObligation).toHaveBeenCalledWith(
        {
          regulator: 'FIC',
          name: 'Submit returns',
          frequency: 'Every month',
          owner: 'Compliance officer',
          nextDue: '2027-01-31',
          lastDone: '2026-10-31',
          evidence: 'Ref 1',
        },
        expect.anything(),
      ),
    );
  });

  it('edits and deletes from the row menu, confirming a delete', async () => {
    api.obligations.mockResolvedValue(rows);
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    fireEvent.keyDown(await screen.findByRole('button', { name: 'More for Approve the RMCP' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect((dialog.getByLabelText('Obligation') as HTMLInputElement).value).toBe(
      'Approve the RMCP',
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.keyDown(screen.getByRole('button', { name: 'More for Approve the RMCP' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    fireEvent.click(confirm.getByRole('button', { name: 'Delete obligation' }));
    await waitFor(() => expect(api.deleteObligation).toHaveBeenCalledWith('a', expect.anything()));
  });

  it('shows a server refusal in the dialog', async () => {
    api.obligations.mockResolvedValue(rows);
    api.saveObligation.mockRejectedValue(new Error('Obligation not found'));
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark done: Approve the RMCP' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Mark done' }));
    expect((await dialog.findByRole('alert')).textContent).toBe('Obligation not found');
  });

  it('is read-only without the edit capability', async () => {
    access.only('view');
    api.obligations.mockResolvedValue(rows);
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    await screen.findByText('Approve the RMCP');
    expect(screen.queryByRole('button', { name: 'Add obligation' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Mark done/ })).toBeNull();
  });

  it('offers to try again when obligations do not load', async () => {
    api.obligations.mockRejectedValue(new Error('down'));
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    expect(await screen.findByText('Obligations could not be loaded.')).toBeDefined();
  });
});

describe('Overview: File reviews', () => {
  const url = '/admin?module=compliance&oview=reviews';
  const review = {
    id: 'fr0',
    adviser: 'Tebogo Sithole',
    period: 'Oct 2026',
    checks: CHECKS,
    files: [
      { client: 'Elsa van Wyk', failed: [1], note: 'Send the record of advice' },
      { client: 'Sipho Dlamini', failed: [], note: '' },
    ],
    createdBy: 'Shawn Francisco',
    createdAt: '2026-11-02T10:00:00Z',
  };

  it('lists past reviews with their findings and opens one', async () => {
    api.fileReviews.mockResolvedValue({ reviews: [review], checks: CHECKS });
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    expect((await screen.findAllByText('1 finding')).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Findings are added to the Breaches and non-compliance register/),
    ).toBeDefined();
    fireEvent.click(
      screen.getByRole('button', { name: 'Open the Oct 2026 review of Tebogo Sithole' }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Record of advice issued')).toBeDefined();
    expect(dialog.getByText('Send the record of advice')).toBeDefined();
    expect(dialog.getByText(/2 files, 1 clean, 1 finding/)).toBeDefined();
    expect(
      dialog.getByText(/were added to the Breaches and non-compliance register/),
    ).toBeDefined();
    fireEvent.click(dialog.getAllByRole('button', { name: 'Close' })[0]);
  });

  it('runs a review: adviser, files, failed checks, then saves', async () => {
    const pages = fakePages();
    renderScreen(<OverviewTab pages={pages} />, url);
    expect(await screen.findByText('No file reviews yet')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Start a review' }));

    fireEvent.click(screen.getByRole('button', { name: 'Finish review' }));
    expect(screen.getByText('Choose the adviser whose files you are reviewing.')).toBeDefined();
    expect(screen.getByText('Pick at least one client file.')).toBeDefined();
    expect(api.addFileReview).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Adviser'), { target: { value: 's1' } });
    expect(screen.getByText('Showing 2 clients looked after by Tebogo Sithole.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add Other Client' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /Show every client/ }));
    expect(screen.getByRole('button', { name: 'Add Other Client' })).toBeDefined();
    fireEvent.change(screen.getByLabelText('Search clients'), { target: { value: 'elsa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Elsa van Wyk' }));
    fireEvent.change(screen.getByLabelText('Search clients'), { target: { value: 'zzz' } });
    expect(screen.getByText('No client matches that name.')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Search clients'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Sipho Dlamini' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Other Client' }));
    expect(screen.getByText('Every client here has been picked.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Other Client from the review' }));

    const file = within(screen.getByRole('region', { name: 'File: Elsa van Wyk' }));
    fireEvent.click(file.getByRole('button', { name: /^Elsa van Wyk/ }));
    fireEvent.click(
      file.getByRole('checkbox', { name: 'Missing or wrong: Record of advice issued' }),
    );
    fireEvent.click(
      file.getByRole('checkbox', { name: 'Missing or wrong: Needs analysis on file' }),
    );
    fireEvent.click(
      file.getByRole('checkbox', { name: 'Missing or wrong: Needs analysis on file' }),
    );
    fireEvent.change(file.getByLabelText('Notes for the adviser'), {
      target: { value: ' Please send it ' },
    });
    expect(file.getByText('1 finding')).toBeDefined();
    expect(screen.getByText(/1 of 2 files clean/)).toBeDefined();
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'Q4 2026' } });

    fireEvent.click(screen.getByRole('button', { name: 'Finish review' }));
    await waitFor(() =>
      expect(api.addFileReview).toHaveBeenCalledWith(
        {
          adviser: 'Tebogo Sithole',
          period: 'Q4 2026',
          checks: CHECKS,
          files: [
            { client: 'Elsa van Wyk', failed: [1], note: 'Please send it' },
            { client: 'Sipho Dlamini', failed: [], note: '' },
          ],
        },
        expect.anything(),
      ),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Review saved. 1 finding added to the breaches register',
        expect.anything(),
      ),
    );
    const [, options] = vi.mocked(toast.success).mock.calls[0] as unknown as [
      string,
      { action: { onClick: () => void } },
    ];
    options.action.onClick();
    expect(pages.openRegister).toHaveBeenCalledWith('breaches');
  });

  it('picks files at random and asks before leaving a review in progress', async () => {
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a review' }));
    // Nothing picked yet: leaving needs no question.
    fireEvent.click(screen.getByRole('button', { name: 'Back to file reviews' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Start a review' }));

    expect(screen.getByText(/Choose an adviser to see their clients/)).toBeDefined();
    fireEvent.change(screen.getByLabelText('Adviser'), { target: { value: 's2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pick 3 at random' }));
    expect(screen.getByRole('region', { name: 'File: Other Client' })).toBeDefined();
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Finish review' }));
    expect(screen.getByText('Say which period the review covers.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const confirm = within(await screen.findByRole('alertdialog'));
    fireEvent.click(confirm.getByRole('button', { name: 'Discard Changes' }));
    expect(await screen.findByText('No file reviews yet')).toBeDefined();
  });

  it('reports a clean review, and a failed save', async () => {
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a review' }));
    fireEvent.change(screen.getByLabelText('Adviser'), { target: { value: 's1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Elsa van Wyk' }));
    api.addFileReview.mockRejectedValueOnce(new Error('Too many files'));
    fireEvent.click(screen.getByRole('button', { name: 'Finish review' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Too many files'));
    fireEvent.click(screen.getByRole('button', { name: 'Finish review' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Review saved. No findings'));
  });

  it('edits the checklist, one check per line', async () => {
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit the checklist' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Checks'), { target: { value: ' \n ' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save list' }));
    expect(dialog.getByRole('alert').textContent).toBe('Keep at least one check.');
    fireEvent.change(dialog.getByLabelText('Checks'), {
      target: { value: Array.from({ length: 41 }, (_, i) => `Check ${i}`).join('\n') },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Save list' }));
    expect(dialog.getByRole('alert').textContent).toBe('A review can have 40 checks at most.');
    fireEvent.change(dialog.getByLabelText('Checks'), {
      target: { value: 'First check\n\nSecond check' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Save list' }));
    await waitFor(() =>
      expect(api.saveFileChecks).toHaveBeenCalledWith(
        ['First check', 'Second check'],
        expect.anything(),
      ),
    );
  });

  it('hides starting a review and editing the list without permission', async () => {
    access.only('view');
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    expect(await screen.findByText('What each file is checked for')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Start a review' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit the checklist' })).toBeNull();
  });

  it('offers to try again when reviews do not load', async () => {
    api.fileReviews.mockRejectedValue(new Error('down'));
    renderScreen(<OverviewTab pages={fakePages()} />, url);
    expect(await screen.findByText('File reviews could not be loaded.')).toBeDefined();
  });
});
