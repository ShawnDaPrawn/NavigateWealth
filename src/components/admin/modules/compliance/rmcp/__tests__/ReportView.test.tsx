import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { RiskReport } from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import type { Person } from '../../subjects';
import { ReportView } from '../ReportView';
import { buildReportPdf } from '../report/reportPdf';
import { liveConfig, person, record, report, staffPerson, staffReport } from './b2Fixtures';
import { renderScreen, spyPages } from './b2Harness';

let allowed: string[] = [];
let people: Person[] = [];

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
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
    isLoading: false,
    isError: false,
  }),
}));
vi.mock('../StartReportDialog', () => ({
  StartReportDialog: ({ open, preset }: { open: boolean; preset?: Person }) =>
    open ? <div role="dialog">Start a report for {preset?.name}</div> : null,
}));
vi.mock('../report/logo', () => ({ loadReportLogo: vi.fn(async () => null) }));
vi.mock('../report/reportPdf', () => ({ buildReportPdf: vi.fn() }));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      rmcpVersion: vi.fn(),
      subject: vi.fn(),
      approve: vi.fn(),
      sendBack: vi.fn(),
      reopenHit: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);
const buildPdf = vi.mocked(buildReportPdf);

const stoppedReport = () =>
  report({
    status: 'stopped',
    band: null,
    score: null,
    scoreBand: null,
    manualBand: '',
    approvedAt: '',
    approvedBy: '',
    nextReviewOn: '',
    screening: {
      ranAt: '2026-11-20T09:05:00Z',
      ranBy: 'Tebogo Sithole',
      lists: [
        {
          listId: 'l1',
          name: 'UN Security Council consolidated list',
          type: 'sanctions',
          versionDate: '2026-11-18',
          entries: 1012,
          hits: 1,
        },
      ],
      hits: [
        {
          id: 'h9',
          listId: 'l1',
          listType: 'sanctions',
          entryName: 'Thandi Nkosi',
          matchedName: 'Thandi Nkosi',
          score: 99,
          dob: '1980',
          reference: 'UN-1',
          details: '',
          notes: [],
          decision: 'confirmed',
          reason: 'Same ID number',
          decidedBy: 'Tebogo Sithole',
          decidedAt: '2026-11-20T09:10:00Z',
        },
      ],
    },
  });

const waitingReport = () =>
  report({ status: 'awaiting_approval', approvedAt: '', approvedBy: '', nextReviewOn: '' });

function show(shown: RiskReport = report()) {
  const pages = spyPages();
  renderScreen(<ReportView report={shown} pages={pages} />);
  return pages;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-29T10:00:00'));
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit'];
  people = [person(), staffPerson()];
  api.rmcp.mockResolvedValue({ live: liveConfig(), draft: null, versions: [] });
  api.rmcpVersion.mockResolvedValue(liveConfig());
  api.subject.mockResolvedValue({ record: record(), reports: [report()] });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.classList.remove('cmp-printing');
});

describe('ReportView', () => {
  it('shows a finalised report page by page', async () => {
    const pages = show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Thandi Nkosi' })).toBeTruthy();
    expect(api.rmcpVersion).toHaveBeenCalledWith('3.2');
    expect(screen.getAllByText('RR-2026-0042').length).toBeGreaterThan(0);

    const first = screen.getByRole('region', { name: 'Page 1 of 4: Summary' });
    expect(within(first).getByText('Client risk report')).toBeTruthy();
    expect(within(first).getByAltText('Navigate Wealth').getAttribute('src')).toBe(
      '/brand-assets/navigate-wealth-logo-light.svg',
    );
    expect(within(first).getByText('High risk')).toBeTruthy();
    expect(within(first).getByText(/Page 1 of 4/)).toBeTruthy();
    expect(
      within(first).getByText(/section 42 of the Financial Intelligence Centre Act/),
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: /Page 2 of 4/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '2. Risk assessment' }));
    const second = screen.getByRole('region', { name: 'Page 2 of 4: Risk assessment' });
    expect(within(second).getByText('Client profile')).toBeTruthy();
    expect(within(second).getByText('Self-employed professional')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '3. Verification and screening' }));
    const third = screen.getByRole('region', { name: /Page 3 of 4/ });
    expect(within(third).getByText('UN Security Council consolidated list')).toBeTruthy();
    expect(within(third).getByText('18 Nov 2026')).toBeTruthy();
    expect(within(third).getByText('Date of birth differs by 14 years')).toBeTruthy();
    expect(within(third).getByText(/Home Affairs link is not connected/)).toBeTruthy();
    expect(within(third).getByText(/AI-assisted/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '4. Requirements and sign-off' }));
    const fourth = screen.getByRole('region', { name: /Page 4 of 4/ });
    expect(within(fourth).getByText(/Approved · 21 Nov 2026/)).toBeTruthy();
    expect(within(fourth).getByText('Report started')).toBeTruthy();
    expect(within(fourth).getByText(/kept for at least 7 years/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'All pages' }));
    expect(screen.getAllByRole('region', { name: /Page \d of 4/ })).toHaveLength(4);

    fireEvent.click(screen.getByRole('button', { name: 'Open client record' }));
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'individual', id: 'c1' });
    fireEvent.click(screen.getByRole('button', { name: /Back to reports/ }));
    expect(pages.close).toHaveBeenCalled();
  });

  it('starts a new report for the same person', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Start a new report' }));
    expect(screen.getByRole('dialog').textContent).toContain('Start a report for Thandi Nkosi');
  });

  it('offers no new report without permission to create', async () => {
    allowed = ['view'];
    show();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Start a new report' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve report' })).toBeNull();
  });

  it('says when the rating has expired and offers a review', async () => {
    api.subject.mockResolvedValue({
      record: record(),
      reports: [report({ nextReviewOn: '2026-11-01' })],
    });
    show(report({ nextReviewOn: '2026-11-01' }));
    expect(await screen.findByText('This rating expired on 1 Nov 2026.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start review' })).toBeTruthy();
  });

  it('points to the newer report when this one is superseded', async () => {
    const newer = report({ id: 'r2', number: 'RR-2027-0003', finalisedAt: '2027-01-05T10:00:00Z' });
    api.subject.mockResolvedValue({ record: record(), reports: [report(), newer] });
    const pages = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open RR-2027-0003' }));
    expect(pages.openReport).toHaveBeenCalledWith('r2');
    expect(screen.getByText(/this report/)).toBeTruthy();
  });

  it('lets an approver approve with a note', async () => {
    allowed = ['view', 'edit', 'approve'];
    api.approve.mockResolvedValue(report());
    show(waitingReport());
    expect(await screen.findByText('This report is waiting for your approval.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve report' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(within(dialog).getByText('Say why you are satisfied.')).toBeTruthy();
    expect(within(dialog).getByText(/Tick the box/)).toBeTruthy();
    expect(api.approve).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Why you are satisfied'), {
      target: { value: ' Evidence seen ' },
    });
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.approve).toHaveBeenCalledWith('r1', 'Evidence seen', undefined));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('shows why an approval failed', async () => {
    allowed = ['view', 'approve'];
    api.approve.mockRejectedValue(new Error('Not allowed'));
    show(waitingReport());
    fireEvent.click(await screen.findByRole('button', { name: 'Approve report' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Why you are satisfied'), {
      target: { value: 'Fine' },
    });
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('lets an approver send a report back with a note', async () => {
    allowed = ['view', 'approve'];
    api.sendBack.mockResolvedValue(report({ status: 'draft' }));
    const pages = show(waitingReport());
    fireEvent.click(await screen.findByRole('button', { name: 'Send back' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    expect(within(dialog).getByText('Say what needs to change.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('What needs to change'), {
      target: { value: 'Proof of address is missing' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    await waitFor(() =>
      expect(api.sendBack).toHaveBeenCalledWith('r1', 'Proof of address is missing'),
    );
    await waitFor(() => expect(pages.close).toHaveBeenCalled());
  });

  it('reports a failed send back', async () => {
    allowed = ['view', 'approve'];
    api.sendBack.mockRejectedValue(new Error('No'));
    show(waitingReport());
    fireEvent.click(await screen.findByRole('button', { name: 'Send back' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('What needs to change'), {
      target: { value: 'Redo' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('tells someone who cannot approve who must', async () => {
    show(waitingReport());
    expect(await screen.findByText('Waiting for Shawn Francisco to approve.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve report' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send back' })).toBeNull();
    expect(screen.getByText('Updates on approval')).toBeTruthy();
  });

  it('explains a stopped report and the duty not to tip off', async () => {
    show(stoppedReport());
    expect(
      await screen.findByText('This report was stopped: a sanctions match was confirmed'),
    ).toBeTruthy();
    expect(screen.getByText(/Tipping off is an offence/)).toBeTruthy();
    expect(screen.getByText(/FICA s26B/)).toBeTruthy();
    expect(screen.getByText(/can reopen the decision/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reopen this decision' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start a new report' })).toBeNull();
    expect(screen.getByText('None: report stopped')).toBeTruthy();
  });

  it('lets an approver reopen a decision confirmed by mistake', async () => {
    allowed = ['view', 'approve'];
    api.reopenHit.mockResolvedValue(report({ status: 'draft' }));
    show(stoppedReport());
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen this decision' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen decision' }));
    await waitFor(() => expect(api.reopenHit).toHaveBeenCalledWith('r1', 'h9'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('reports a failed reopen', async () => {
    allowed = ['view', 'approve'];
    api.reopenHit.mockRejectedValue(new Error('No'));
    show(stoppedReport());
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen this decision' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reopen decision' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('prints only the report', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalled();
    expect(document.body.classList.contains('cmp-printing')).toBe(true);
    const copy = screen.getByTestId('report-print-copy');
    expect(copy.querySelectorAll('[data-report-sheet]')).toHaveLength(4);

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(screen.queryByTestId('report-print-copy')).toBeNull();
    expect(document.body.classList.contains('cmp-printing')).toBe(false);

    // Printing from the browser's own menu makes the same copy.
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(screen.getByTestId('report-print-copy')).toBeTruthy();
    print.mockRestore();
  });

  it('downloads the PDF under the report number and name', async () => {
    const save = vi.fn();
    buildPdf.mockResolvedValue({ save } as unknown as Awaited<ReturnType<typeof buildReportPdf>>);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Download PDF' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('Risk report RR-2026-0042 Thandi Nkosi.pdf'),
    );
    expect(buildPdf.mock.calls[0][3]).toMatchObject({
      retentionYears: 7,
      adviserName: 'Tebogo Sithole',
    });
  });

  it('says when the PDF could not be made', async () => {
    buildPdf.mockRejectedValue(new Error('boom'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Download PDF' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The PDF could not be created. Try again.'),
    );
  });

  it('falls back to the live configuration when the version cannot be read', async () => {
    api.rmcpVersion.mockRejectedValue(new Error('gone'));
    show();
    expect(await screen.findByText('RMCP version 3.2 could not be loaded.')).toBeTruthy();
    expect(screen.getByRole('region', { name: /Page 1 of 4/ })).toBeTruthy();
  });

  it('offers a retry when no configuration can be read', async () => {
    api.rmcpVersion.mockRejectedValue(new Error('gone'));
    api.rmcp.mockRejectedValue(new Error('gone'));
    const pages = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.rmcp.mock.calls.length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole('button', { name: /Back to reports/ }));
    expect(pages.close).toHaveBeenCalled();
  });

  it('uses the staff wording for a staff report', async () => {
    api.subject.mockResolvedValue({
      record: record({ subjectId: 's1', subjectKind: 'staff', requirements: {} }),
      reports: [],
    });
    const pages = show(staffReport());
    const first = await screen.findByRole('region', { name: 'Page 1 of 4: Summary' });
    expect(within(first).getByText('Staff screening report')).toBeTruthy();
    expect(within(first).getByText(/FIC Directive 8/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '2. Screening questions' })).toBeTruthy();
    expect(screen.getByText('This is the only report.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open staff record' }));
    expect(pages.openSubject).toHaveBeenCalledWith({ kind: 'staff', id: 's1' });
  });

  it('keeps the record of a person who has left the list', async () => {
    people = [];
    show();
    expect(await screen.findByText(/no longer in the client list/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start a new report' })).toBeNull();
  });
});
