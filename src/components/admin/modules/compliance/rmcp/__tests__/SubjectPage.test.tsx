import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { ScreeningAlert } from '../../../../../../shared/compliance';
import { complianceApi } from '../../api';
import type { SubjectRef } from '../../pages';
import type { Person } from '../../subjects';
import { SubjectPage } from '../SubjectPage';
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
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      rmcpVersion: vi.fn(),
      subject: vi.fn(),
      lists: vi.fn(),
      updateSubject: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);

const alert = (over: Partial<ScreeningAlert> = {}): ScreeningAlert => ({
  id: 'a1',
  subjectId: 'c1',
  subjectName: 'Thandi Nkosi',
  listId: 'l1',
  listName: 'UN Security Council consolidated list',
  listType: 'sanctions',
  entryName: 'T. Nkosi',
  score: 88,
  details: 'Added 26 Nov 2026',
  status: 'open',
  reason: '',
  decidedBy: '',
  createdAt: '2026-11-26T08:00:00Z',
  updatedAt: '2026-11-26T08:00:00Z',
  ...over,
});

const CLIENT: SubjectRef = { kind: 'individual', id: 'c1' };
const STAFF: SubjectRef = { kind: 'staff', id: 's1' };

function show(subject: SubjectRef = CLIENT) {
  const pages = spyPages();
  renderScreen(<SubjectPage subject={subject} pages={pages} />);
  return pages;
}

const rail = () => screen.getByRole('navigation', { name: 'Compliance record sections' });
const openSection = (name: string | RegExp) =>
  fireEvent.click(within(rail()).getByRole('button', { name }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-29T10:00:00'));
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit'];
  people = [person(), staffPerson()];
  api.rmcp.mockResolvedValue({ live: liveConfig(), draft: null, versions: [] });
  api.rmcpVersion.mockResolvedValue(liveConfig());
  api.subject.mockResolvedValue({ record: record(), reports: [report()] });
  api.lists.mockResolvedValue({
    lists: [],
    alerts: [
      alert(),
      alert({
        id: 'a2',
        status: 'cleared',
        reason: 'Different person',
        decidedBy: 'Shawn Francisco',
      }),
      alert({ id: 'a3', subjectId: 'someone-else', entryName: 'Not shown' }),
    ],
  });
  api.updateSubject.mockResolvedValue(record());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SubjectPage', () => {
  it('gives the approver’s reason for a rating the approver changed', async () => {
    api.subject.mockResolvedValue({
      record: record(),
      reports: [
        report({
          manualBand: '',
          note: 'The adviser’s own words.',
          approvalNote: 'Cash business: watch closely.',
        }),
      ],
    });
    show();
    expect(
      await screen.findByText(
        'Raised from medium by Shawn Francisco: Cash business: watch closely.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/The adviser’s own words/)).toBeNull();
  });

  it('names nobody when the rating is what the RMCP version of the report gives', async () => {
    // The live version would rate the same answers Low.
    const live = liveConfig();
    const strict = liveConfig();
    strict.frameworks.individual.mediumFrom = 1;
    live.version = '9.0';
    live.frameworks.individual.mediumFrom = 90;
    live.frameworks.individual.highFrom = 95;
    api.rmcp.mockResolvedValue({ live, draft: null, versions: [] });
    api.rmcpVersion.mockResolvedValue(strict);
    api.subject.mockResolvedValue({
      record: record(),
      reports: [report({ manualBand: '', band: 'medium', note: 'No change made.' })],
    });
    show();
    expect(await screen.findByText('41')).toBeTruthy();
    await waitFor(() => expect(api.rmcpVersion).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText(/^(Raised|Lowered) from/)).toBeNull();
  });

  it('shows the rating, what is missing and the way to the client record', async () => {
    const pages = show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Thandi Nkosi' })).toBeTruthy();
    expect(api.subject).toHaveBeenCalledWith('c1', 'individual');
    expect(screen.getByText(/adviser Tebogo Sithole/)).toBeTruthy();
    expect(screen.queryByText(/8001015009087/)).toBeNull();
    expect(screen.getByText('Next review 21 Nov 2027')).toBeTruthy();
    expect(screen.getByText('41')).toBeTruthy();
    // Tebogo raised it by hand; Shawn only approved the report.
    expect(
      screen.getByText(
        'Raised from medium by Tebogo Sithole: Raised because the business is cash intensive.',
      ),
    ).toBeTruthy();
    await waitFor(() => expect(screen.getByText('1 screening alert open')).toBeTruthy());

    expect(screen.getByText(/requirements? (is|are) outstanding\./)).toBeTruthy();
    const todo = screen.getByRole('list', { name: 'Outstanding requirements' });
    expect(within(todo).getByText('Source of wealth evidence')).toBeTruthy();

    expect(screen.getByRole('link', { name: 'Open the client record' }).getAttribute('href')).toBe(
      '/admin?module=clients&client=c1&ctab=compliance',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open latest report' }));
    expect(pages.openReport).toHaveBeenCalledWith('r1');
    fireEvent.click(screen.getByRole('button', { name: 'RR-2026-0042' }));
    expect(pages.openReport).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Start a review' }));
    expect(screen.getByRole('dialog').textContent).toContain('Start a report for Thandi Nkosi');

    fireEvent.click(screen.getByRole('button', { name: /Back to people/ }));
    expect(pages.close).toHaveBeenCalled();
  });

  it('lists the requirements and records one by hand', async () => {
    show();
    await screen.findByRole('heading', { level: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'See what is missing' }));
    expect(screen.getByText(/What a high rating requires under RMCP version 3.2/)).toBeTruthy();
    // Proven by the report: read only, with a link to it.
    expect(screen.getAllByText(/Proven by the risk report/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Record: Sanctions screening/ })).toBeNull();
    // Recorded by hand before.
    expect(screen.getByRole('button', { name: /Change: Source of funds declared/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Record: Source of wealth evidence' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Add a short note so there is a record.')).toBeTruthy();
    expect(api.updateSubject).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText('Evidence'), {
      target: { value: ' Audited accounts ' },
    });
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-11-28' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.updateSubject).toHaveBeenCalledWith('c1', {
        kind: 'individual',
        requirement: {
          id: 'sow',
          state: {
            status: 'done',
            evidence: 'Audited accounts',
            recordedBy: '',
            recordedAt: '2026-11-28',
          },
        },
      }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Recorded'));
  });

  it('keeps approval for the key individual or compliance officer', async () => {
    api.subject.mockResolvedValue({
      record: record(),
      reports: [report({ approvedAt: '', approvedBy: '' })],
    });
    show();
    await screen.findByRole('heading', { level: 1 });
    openSection(/Due diligence requirements/);
    expect(screen.getByText(/Needs the key individual or compliance officer/)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Approve: Senior management approval/ }),
    ).toBeNull();
  });

  it('lets an approver approve and shows a failed save', async () => {
    allowed = ['view', 'edit', 'approve'];
    api.subject.mockResolvedValue({
      record: record(),
      reports: [report({ approvedAt: '', approvedBy: '' })],
    });
    api.updateSubject.mockRejectedValue(new Error('Not saved'));
    show();
    await screen.findByRole('heading', { level: 1 });
    openSection(/Due diligence requirements/);
    fireEvent.click(screen.getByRole('button', { name: 'Approve: Senior management approval' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Why you are satisfied'), {
      target: { value: 'Seen the evidence' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.updateSubject).toHaveBeenCalled());
    expect(api.updateSubject.mock.calls[0][1].requirement?.id).toBe('approve');
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('sends purpose and monitoring items to the relationship section', async () => {
    api.subject.mockResolvedValue({ record: record({ purpose: '' }), reports: [report()] });
    show();
    await screen.findByRole('heading', { level: 1 });
    openSection(/Due diligence requirements/);
    fireEvent.click(
      screen.getByRole('button', { name: 'Record: Purpose of the relationship recorded' }),
    );
    expect(screen.getByLabelText('Why they came to us')).toBeTruthy();
  });

  it('saves the purpose of the relationship and closer monitoring', async () => {
    show();
    await screen.findByRole('heading', { level: 1 });
    openSection('Relationship');
    expect(screen.getByText(/FICA s21A/)).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Why they came to us'), {
      target: { value: 'Retirement planning and life cover ' },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(api.updateSubject).toHaveBeenCalledWith('c1', {
        kind: 'individual',
        purpose: 'Retirement planning and life cover',
        expectedPayments: 'Monthly debit order from own account',
        expectedValue: 'Under R250 000',
      }),
    );

    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() =>
      expect(api.updateSubject).toHaveBeenCalledWith('c1', {
        kind: 'individual',
        closeMonitoring: true,
      }),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Closer monitoring switched on'),
    );
  });

  it('shows the relationship read-only without permission to edit', async () => {
    allowed = ['view'];
    show();
    await screen.findByRole('heading', { level: 1 });
    openSection('Relationship');
    expect(screen.queryByLabelText('Why they came to us')).toBeNull();
    expect(screen.getByText('Retirement planning')).toBeTruthy();
    expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(true);
    openSection('Ending the relationship');
    expect(screen.getByText(/You do not have permission to record this/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start a review' })).toBeNull();
  });

  it('lists every report and opens one', async () => {
    api.subject.mockResolvedValue({
      record: record(),
      reports: [
        report(),
        report({
          id: 'r0',
          number: 'RR-2025-0007',
          finalisedAt: '2025-11-20T10:00:00Z',
          band: 'medium',
        }),
      ],
    });
    const pages = show();
    await screen.findByRole('heading', { level: 1 });
    openSection(/Reports/);
    expect(screen.getByText('2 reports')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open report RR-2025-0007' }));
    expect(pages.openReport).toHaveBeenCalledWith('r0');
  });

  it('shows the latest screening and this person’s alerts', async () => {
    const pages = show();
    await screen.findByRole('heading', { level: 1 });
    openSection(/Screening/);
    await waitFor(() => expect(screen.getByText('1 open')).toBeTruthy());
    expect(screen.getAllByText('T. Nkosi')).toHaveLength(2);
    expect(screen.queryByText('Not shown')).toBeNull();
    expect(screen.getByText(/Shawn Francisco decided on/)).toBeTruthy();
    expect(screen.getByText('Domestic prominent influential persons')).toBeTruthy();
    expect(screen.getAllByText(/version of 18 Nov 2026/).length).toBe(1);
    expect(screen.getByText(/Date of birth differs by 14 years/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Decide in Screening lists' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('lists');
    fireEvent.click(screen.getByRole('button', { name: 'Open RR-2026-0042' }));
    expect(pages.openReport).toHaveBeenCalledWith('r1');
  });

  it('links the declarations to the client record', async () => {
    show();
    await screen.findByRole('heading', { level: 1 });
    openSection('Declarations');
    expect(
      screen
        .getByRole('link', { name: 'Open the declarations on the client record' })
        .getAttribute('href'),
    ).toBe('/admin?module=clients&client=c1&ctab=compliance');
  });

  it('ends the relationship after a confirmation', async () => {
    show();
    await screen.findByRole('heading', { level: 1 });
    openSection('Ending the relationship');
    expect(screen.getByText(/FICA\s+s21E/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Decline or end the relationship/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'End relationship' }));
    expect(within(dialog).getByText('Describe what happened.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('What happened'), {
      target: { value: 'No document after three requests' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'End relationship' }));
    await screen.findByText('End the relationship with Thandi Nkosi?');
    expect(api.updateSubject).not.toHaveBeenCalled();
    const buttons = screen.getAllByRole('button', { name: 'End relationship' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(api.updateSubject).toHaveBeenCalledWith('c1', {
        kind: 'individual',
        ended: { reason: 'Could not verify identity: No document after three requests' },
      }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it('shows an ended relationship prominently and stops new reports', async () => {
    api.subject.mockResolvedValue({
      record: record({ endedAt: '2026-11-25T08:00:00Z', endedReason: 'Other: moved abroad' }),
      reports: [report()],
    });
    show();
    expect(
      await screen.findByText('The relationship was declined or ended on 25 Nov 2026.'),
    ).toBeTruthy();
    expect(screen.getAllByText('Relationship ended').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Start a review' })).toBeNull();
    openSection('Relationship ended');
    expect(screen.getByText('Other: moved abroad')).toBeTruthy();
    expect(screen.getByText(/kept for at least\s+7 years/)).toBeTruthy();
    openSection('Relationship');
    expect(screen.queryByLabelText('Why they came to us')).toBeNull();
  });

  it('uses the staff wording and links to Personnel', async () => {
    api.subject.mockResolvedValue({
      record: record({ subjectId: 's1', subjectKind: 'staff', requirements: {}, purpose: '' }),
      reports: [staffReport()],
    });
    show(STAFF);
    expect(await screen.findByRole('heading', { level: 1, name: 'Tebogo Sithole' })).toBeTruthy();
    expect(api.subject).toHaveBeenCalledWith('s1', 'staff');
    expect(screen.getByText('Staff · Financial adviser')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open in Personnel' }).getAttribute('href')).toBe(
      '/admin?module=personnel&person=s1&personTab=compliance',
    );
    expect(
      screen.getByText(/should not deal with clients until screening is complete/),
    ).toBeTruthy();
    expect(screen.getByText('FIC Directive 8: competence and integrity')).toBeTruthy();
    expect(within(rail()).queryByRole('button', { name: 'Relationship' })).toBeNull();
    expect(within(rail()).queryByRole('button', { name: 'Declarations' })).toBeNull();
    openSection(/Screening requirements/);
    expect(screen.getByText(/FIC Directive 8 requires staff to be screened/)).toBeTruthy();
    expect(screen.getByText('Criminal record check')).toBeTruthy();
  });

  it('handles someone with no reports who has left the client list', async () => {
    people = [];
    api.subject.mockResolvedValue({
      record: record({ requirements: {}, purpose: '' }),
      reports: [],
    });
    api.lists.mockResolvedValue({ lists: [], alerts: [] });
    show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Unknown person' })).toBeTruthy();
    expect(screen.getByText('This person is no longer in the client list.')).toBeTruthy();
    expect(screen.getByText('Not rated yet.')).toBeTruthy();
    expect(screen.getByText('No risk report has been started.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open the client record' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Start a report/ })).toBeNull();
    openSection(/Reports/);
    expect(screen.getByText('No risk reports yet')).toBeTruthy();
    openSection(/Screening/);
    expect(screen.getByText(/Not screened yet/)).toBeTruthy();
    expect(screen.getByText(/No alerts\./)).toBeTruthy();
    openSection('Declarations');
    expect(screen.getByText(/no profile to open/)).toBeTruthy();
  });

  it('offers the first report, and the open one once it exists', async () => {
    api.subject.mockResolvedValue({ record: record(), reports: [] });
    const first = renderScreen(<SubjectPage subject={CLIENT} pages={spyPages()} />);
    await screen.findByRole('heading', { level: 1 });
    openSection(/Reports/);
    expect(screen.getAllByRole('button', { name: 'Start a report' }).length).toBe(2);
    openSection(/Due diligence requirements/);
    fireEvent.click(screen.getByRole('button', { name: 'Start a report: Sanctions screening' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    first.unmount();

    api.subject.mockResolvedValue({
      record: record(),
      reports: [
        report({
          id: 'r5',
          number: 'RR-2026-0060',
          status: 'draft',
          band: null,
          score: null,
          finalisedAt: '',
          approvedAt: '',
        }),
      ],
    });
    const pages = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue the report' }));
    expect(pages.openReport).toHaveBeenCalledWith('r5');
    expect(screen.getByText('Report RR-2026-0060 is in progress.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start a report' })).toBeNull();
  });

  it('warns about a stopped report and an RMCP that is not approved', async () => {
    api.rmcp.mockResolvedValue({ live: null, draft: liveConfig(), versions: [] });
    api.subject.mockResolvedValue({
      record: record(),
      reports: [
        report({
          id: 'r7',
          number: 'RR-2026-0070',
          status: 'stopped',
          band: null,
          finalisedAt: '',
          approvedAt: '',
        }),
      ],
    });
    const pages = show();
    expect(
      await screen.findByText('The latest report was stopped: a sanctions match was confirmed.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open RR-2026-0070' }));
    expect(pages.openReport).toHaveBeenCalledWith('r7');
    expect(screen.getByText('The RMCP has not been approved yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open the configuration' }));
    expect(pages.openRmcp).toHaveBeenCalledWith('config');
    expect(screen.getByText('No report has been finalised.')).toBeTruthy();
  });

  it('offers a retry when the record does not load', async () => {
    api.subject.mockRejectedValue(new Error('down'));
    const pages = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.subject.mock.calls.length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole('button', { name: /Back to people/ }));
    expect(pages.close).toHaveBeenCalled();
  });
});
