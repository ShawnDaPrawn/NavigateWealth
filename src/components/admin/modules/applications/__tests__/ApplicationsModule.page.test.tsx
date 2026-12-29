/**
 * Applications: status tabs with counts in the address, a Review button and
 * ⋯ per row, the review / complete-on-behalf / preview pages in the address,
 * and the approve confirmation that says what approval does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { DataRouter } from '@/test/DataRouter';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient } from '@/test/utils';
import type { Application } from '../types';

const app = (id: string, status: Application['status'], first: string): Application =>
  ({
    id,
    user_id: `u-${id}`,
    status,
    created_at: '2026-07-09T09:00:00Z',
    updated_at: '2026-07-09T09:10:00Z',
    submitted_at: '2026-07-09T09:01:00Z',
    application_number: `APP-2026-${id}`,
    application_data: { firstName: first, lastName: 'Hendricks', emailAddress: `${first}@x.co` },
    user_email: `${first}@x.co`,
    user_name: `${first} Hendricks`,
    origin: 'admin_import',
  }) as unknown as Application;

const rows = [
  app('0190', 'submitted', 'Nadia'),
  app('0191', 'approved', 'Riaan'),
  app('0192', 'in_progress', 'Lindiwe'),
];
const api = vi.hoisted(() => ({
  getApplications: vi.fn(),
  getStats: vi.fn(),
  getApplicationDetail: vi.fn(),
  approveApplication: vi.fn(),
  declineApplication: vi.fn(),
  resendInvite: vi.fn(),
}));
const toastError = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
const toastWarning = vi.hoisted(() => vi.fn());
const sendDirectMessage = vi.hoisted(() => vi.fn());
const downloadPdf = vi.hoisted(() => vi.fn());
vi.mock('../../communication', () => ({
  communicationApi: { sendDirectMessage: (p: unknown) => sendDirectMessage(p) },
}));
vi.mock('../components/application-pdf', () => ({
  downloadApplicationAsPdf: (a: unknown) => downloadPdf(a),
}));

vi.mock('../api', () => ({ applicationsApi: api }));
vi.mock('sonner', () => ({
  toast: {
    success: (m: string) => toastSuccess(m),
    error: (m: string) => toastError(m),
    warning: (m: string) => toastWarning(m),
    info: vi.fn(),
  },
}));
vi.mock('../../../../auth/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { id: 'admin-1', role: 'admin' } }),
}));
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true }),
}));
vi.mock('../components/ReviewPage', () => ({
  ReviewPage: (props: {
    application: Application;
    backLabel: string;
    onClose: () => void;
    onApprove: (a: Application) => void;
  }) => (
    <div>
      <h1>{props.application.application_data.firstName} Hendricks</h1>
      <button onClick={props.onClose}>Back to {props.backLabel.toLowerCase()}</button>
      <button onClick={() => props.onApprove(props.application)}>Approve</button>
    </div>
  ),
}));
vi.mock('../components/CompleteOnBehalfPage', () => ({
  CompleteOnBehalfPage: (props: { application: Application }) => (
    <h1>Complete application for {props.application.application_data.firstName}</h1>
  ),
}));
vi.mock('../components/ApplicationPreviewPage', () => ({
  ApplicationPreviewPage: () => <p>Nothing you type here is saved.</p>,
}));

import { ApplicationsModule } from '../ApplicationsModule';

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}
function renderAt(url = '/admin?module=applications') {
  render(
    <QueryClientProvider client={makeTestQueryClient()}>
      <DataRouter initialEntries={[url]}>
        <ApplicationsModule />
        <Location />
      </DataRouter>
    </QueryClientProvider>,
  );
}

function setup() {
  api.getApplications.mockImplementation(async (tab: string) =>
    tab === 'all'
      ? rows
      : rows.filter((r) =>
          tab === 'pending'
            ? r.status === 'submitted'
            : tab === 'incomplete'
              ? r.status === 'in_progress'
              : r.status === tab,
        ),
  );
  api.getStats.mockResolvedValue({
    total: 187,
    submitted_for_review: 183,
    approved: 2,
    declined: 1,
    invited: 0,
    incomplete: 1,
  });
  api.getApplicationDetail.mockImplementation(async (id: string) => {
    const found = rows.find((r) => r.id === id);
    if (!found) throw new Error('404');
    return found;
  });
  api.approveApplication.mockResolvedValue({});
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Applications page', () => {
  it('shows status tabs with counts (All = total) and keeps the tab in the address', async () => {
    setup();
    renderAt();
    await screen.findByText('Nadia Hendricks');
    expect(screen.getByRole('tab', { name: /Pending review/ }).textContent).toContain('183');
    expect(screen.getByRole('tab', { name: /All/ }).textContent).toContain('187');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /All/ }), { button: 0 });
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe('?module=applications&status=all'),
    );
    await screen.findByText('Riaan Hendricks');
    expect(screen.getByRole('button', { name: 'Open client' })).toBeDefined();
  });

  it('has a Review button and ⋯ per row, and opens the review as a page', async () => {
    setup();
    renderAt();
    await screen.findByText('Nadia Hendricks');
    expect(screen.getByRole('button', { name: 'More actions for Nadia Hendricks' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Filter by origin' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Nadia Hendricks' }));
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe(
        '?module=applications&application=0190',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to pending review' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Applications' }));
  });

  it('confirms approval with what it does', async () => {
    setup();
    renderAt('/admin?module=applications&application=0190');
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Nadia Hendricks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Approve Nadia Hendricks?')).toBeDefined();
    expect(within(dialog).getByText(/creates the client profile/)).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm approval' }));
    await waitFor(() => expect(api.approveApplication).toHaveBeenCalledWith('0190'));
  });

  it('drops an unknown application from the address with a message', async () => {
    setup();
    renderAt('/admin?module=applications&application=nope');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Application not found'));
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe('?module=applications'),
    );
  });

  it('opens the form preview and complete-on-behalf as pages', async () => {
    setup();
    renderAt();
    await screen.findByText('Nadia Hendricks');
    fireEvent.click(screen.getByRole('button', { name: /Preview form/ }));
    await screen.findByText('Nothing you type here is saved.');
    expect(screen.getByTestId('search').textContent).toBe('?module=applications&preview=form');
    cleanup();
    renderAt('/admin?module=applications&behalf=0190');
    await screen.findByRole('heading', { name: 'Complete application for Nadia' });
  });

  it('shows the per-tab empty state', async () => {
    setup();
    renderAt('/admin?module=applications&status=invited');
    await screen.findByRole('heading', { name: 'No invited applicants' });
    expect(screen.getAllByRole('button', { name: /Invite applicant/ }).length).toBe(2);
  });

  it('sends a reminder to an incomplete applicant after confirming', async () => {
    setup();
    sendDirectMessage.mockResolvedValue({ success: true, messageId: 'm1', status: 'completed' });
    renderAt('/admin?module=applications&status=incomplete');
    await screen.findByText('Lindiwe Hendricks');
    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'More actions for Lindiwe Hendricks' }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Send reminder' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Send a reminder to Lindiwe Hendricks?')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send reminder' }));
    await waitFor(() => expect(sendDirectMessage).toHaveBeenCalled());
    expect(sendDirectMessage.mock.calls[0][0]).toMatchObject({
      clientId: 'u-0192',
      sendEmail: true,
      clientEmail: 'Lindiwe@x.co',
    });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Reminder sent to Lindiwe@x.co'));
  });

  it('downloads an approved application as a PDF', async () => {
    setup();
    downloadPdf.mockResolvedValue(undefined);
    renderAt('/admin?module=applications&status=approved');
    await screen.findByText('Riaan Hendricks');
    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'More actions for Riaan Hendricks' }),
      {
        button: 0,
        ctrlKey: false,
      },
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Download PDF' }));
    await waitFor(() => expect(downloadPdf).toHaveBeenCalled());
    expect(downloadPdf.mock.calls[0][0]).toMatchObject({ id: '0191' });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('PDF downloaded'));
  });

  it('says when no application matches the filters, with Clear filters', async () => {
    setup();
    renderAt();
    await screen.findByText('Nadia Hendricks');
    fireEvent.change(screen.getByLabelText('Search applications'), { target: { value: 'zzz' } });
    expect(
      screen.getByRole('heading', { name: 'No applications match your filters' }),
    ).toBeDefined();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' }).at(-1)!);
    expect(screen.getByText('Nadia Hendricks')).toBeDefined();
  });

  it('tells a failed load of a linked application apart from a missing one', async () => {
    setup();
    api.getApplicationDetail.mockRejectedValue(new Error('Network down'));
    renderAt('/admin?module=applications&application=0190');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't open the application"));
  });
});

describe('Applications table actions', () => {
  beforeEach(setup);
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  async function openMenu(first: string) {
    const menu = await screen.findByRole('button', {
      name: 'More actions for ' + first + ' Hendricks',
    });
    fireEvent.pointerDown(menu, { button: 0, ctrlKey: false });
  }
  async function choose(first: string, name: string) {
    await openMenu(first);
    fireEvent.click(await screen.findByRole('menuitem', { name }));
  }

  it('requires a reason, preserves it on failure and refreshes counts after a successful rejection', async () => {
    api.declineApplication.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({});
    renderAt();
    await choose('Nadia', 'Reject');
    const reason = screen.getByLabelText<HTMLTextAreaElement>(/Reason/);
    fireEvent.change(reason, { target: { value: '  ' } });
    click('Reject application');
    expect(screen.getByText('Please provide a reason for rejection')).toBeTruthy();
    expect(document.activeElement).toBe(reason);
    expect(api.declineApplication).not.toHaveBeenCalled();
    fireEvent.change(reason, { target: { value: 'Missing proof of address' } });
    click('Reject application');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Offline'));
    expect(reason.value).toBe('Missing proof of address');
    expect(api.getStats).toHaveBeenCalledOnce();
    click('Reject application');
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Application rejected'));
    expect(api.declineApplication).toHaveBeenLastCalledWith('0190', 'Missing proof of address');
    expect(api.getStats).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the approval confirmation open for retry after an API failure', async () => {
    api.approveApplication.mockRejectedValueOnce(new Error('Offline'));
    renderAt();
    await choose('Nadia', 'Approve');
    click('Confirm approval');
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Couldn't approve the application. Try again."),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
    click('Confirm approval');
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Application approved'));
    expect(api.approveApplication).toHaveBeenLastCalledWith('0190');
    expect(api.getApplications).toHaveBeenCalledTimes(2);
  });

  it('says when the client could not be emailed about a decision', async () => {
    api.approveApplication.mockResolvedValueOnce(false);
    api.declineApplication.mockResolvedValueOnce(false);
    renderAt();
    await choose('Nadia', 'Approve');
    click('Confirm approval');
    await waitFor(() =>
      expect(toastWarning).toHaveBeenLastCalledWith(
        'Application approved, but the client could not be emailed',
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await choose('Nadia', 'Reject');
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Missing papers' } });
    click('Reject application');
    await waitFor(() =>
      expect(toastWarning).toHaveBeenLastCalledWith(
        'Application rejected, but the client could not be emailed',
      ),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('allows resending an invitation after both a service refusal and a lost connection', async () => {
    api.getApplications.mockResolvedValue([app('invite', 'invited', 'Sam')]);
    api.resendInvite
      .mockResolvedValueOnce({ success: false, error: 'Expired' })
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ success: true });
    renderAt('/admin?module=applications&status=invited');
    for (const error of ['Expired', 'Offline']) {
      await choose('Sam', 'Resend invite');
      await waitFor(() => expect(toastError).toHaveBeenLastCalledWith(error));
      expect(toastSuccess).not.toHaveBeenCalled();
    }
    await choose('Sam', 'Resend invite');
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Invitation re-sent'));
    expect(api.resendInvite).toHaveBeenLastCalledWith('invite');
  });

  it('blocks a reminder when neither email field is populated', async () => {
    const incomplete = app('r2', 'in_progress', 'Alex');
    incomplete.user_email = '';
    incomplete.application_data.emailAddress = '';
    api.getApplications.mockResolvedValue([incomplete]);
    renderAt('/admin?module=applications&status=incomplete');
    await choose('Alex', 'Send reminder');
    expect(toastError).toHaveBeenCalledWith('No email address on this application');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(sendDirectMessage).not.toHaveBeenCalled();
  });

  it('treats a rejected delivery as a failed reminder even when the request succeeded', async () => {
    sendDirectMessage.mockResolvedValueOnce({
      success: true,
      status: 'rejected',
      failureReason: 'Undeliverable',
    });
    renderAt('/admin?module=applications&status=incomplete');
    await choose('Lindiwe', 'Send reminder');
    const confirmation = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Send reminder' }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Failed to send the reminder. Please try again.'),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('returns to the approved list after review and opens the linked client', async () => {
    renderAt('/admin?module=applications&status=approved');
    await choose('Riaan', 'View application');
    await screen.findByRole('heading', { name: 'Riaan Hendricks' });
    click('Back to approved');
    fireEvent.click(await screen.findByRole('button', { name: 'Open client' }));
    await waitFor(() => {
      const params = new URLSearchParams(screen.getByTestId('search').textContent ?? '');
      expect(params.get('module')).toBe('clients');
      expect(params.get('clientId')).toBe('u-0191');
      expect(params.has('application')).toBe(false);
    });
  });

  it('opens an invited application for completion from its row menu', async () => {
    const invited = app('0193', 'invited', 'Kabelo');
    api.getApplications.mockResolvedValue([invited]);
    api.getApplicationDetail.mockResolvedValue(invited);
    renderAt('/admin?module=applications&status=invited');
    await choose('Kabelo', 'Complete on behalf');
    await screen.findByRole('heading', { name: 'Complete application for Kabelo' });
    await waitFor(() => expect(screen.getByTestId('search').textContent).toContain('behalf=0193'));
  });

  it('does not offer to complete a submitted application, which refuses every save', async () => {
    renderAt();
    await openMenu('Nadia');
    expect(await screen.findByRole('menuitem', { name: 'Approve' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Complete on behalf' })).toBeNull();
  });

  it('falls back to the rejected row if detail is unavailable and reports export failure', async () => {
    const rejected = { ...app('r1', 'declined', 'Kai'), review_notes: 'Missing documentation' };
    api.getApplications.mockResolvedValue([rejected]);
    api.getApplicationDetail.mockRejectedValueOnce(new Error('Offline'));
    downloadPdf.mockRejectedValueOnce(new Error('Export failed'));
    renderAt('/admin?module=applications&status=rejected');
    await choose('Kai', 'Download PDF');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to generate PDF'));
    expect(downloadPdf).toHaveBeenCalledWith(rejected);
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('pages through results, searches across pages by number and handles a failed row load', async () => {
    api.getApplications.mockResolvedValue(
      Array.from({ length: 26 }, (_, i) => app(String(i), 'submitted', 'Client' + i)),
    );
    api.getApplicationDetail.mockRejectedValueOnce(new Error('Offline'));
    renderAt();
    await screen.findByText('Client0 Hendricks');
    expect(screen.queryByText('Client25 Hendricks')).toBeNull();
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByText('Showing 26–26 of 26')).toBeTruthy();
    fireEvent.click(screen.getByText('Previous'));
    expect(screen.getByText('Showing 1–25 of 26')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search applications'), {
      target: { value: 'app-2026-25' },
    });
    expect(screen.getByText('Showing 1–1 of 1')).toBeTruthy();
    fireEvent.click(screen.getByText('Client25 Hendricks'));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Failed to load application details'),
    );
    expect(api.getApplicationDetail).toHaveBeenCalledWith('25');
  });

  it('goes back a page when the last row of the last page has been dealt with', async () => {
    const many = Array.from({ length: 26 }, (_, i) => app(String(i), 'submitted', 'Client' + i));
    api.getApplications.mockResolvedValueOnce(many).mockResolvedValue(many.slice(0, 25));
    renderAt();
    await screen.findByText('Client0 Hendricks');
    fireEvent.click(screen.getByText('Next'));
    expect(screen.getByText('Showing 26–26 of 26')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText('Showing 1–25 of 25');
    expect(screen.getByText('Client24 Hendricks')).toBeTruthy();
    expect(screen.getByText('Previous').closest('button')?.disabled).toBe(true);
    expect(screen.getByText('Next').closest('button')?.disabled).toBe(true);
  });

  const openTab = (name: RegExp) =>
    fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

  it('ignores a slow answer for a tab that is no longer open', async () => {
    let answerPending: (list: Application[]) => void = () => undefined;
    api.getApplications.mockImplementation((tab: string) =>
      tab === 'pending'
        ? new Promise<Application[]>((resolve) => {
            answerPending = resolve;
          })
        : Promise.resolve([rows[1]]),
    );
    renderAt();
    openTab(/Approved/);
    await screen.findByText('Riaan Hendricks');
    await act(async () => answerPending([rows[0]]));
    expect(screen.getByText('Riaan Hendricks')).toBeTruthy();
    expect(screen.queryByText(/No approved/)).toBeNull();
  });

  it('says that another tab is loading, and does not call it empty meanwhile', async () => {
    let answerApproved: (list: Application[]) => void = () => undefined;
    api.getApplications.mockImplementation((tab: string) =>
      tab === 'approved'
        ? new Promise<Application[]>((resolve) => {
            answerApproved = resolve;
          })
        : Promise.resolve([rows[0]]),
    );
    renderAt();
    await screen.findByText('Nadia Hendricks');
    openTab(/Approved/);
    await screen.findByText('Loading applications, please wait…');
    expect(screen.queryByText(/No approved/)).toBeNull();
    await act(async () => answerApproved([rows[1]]));
    expect(screen.getByText('Riaan Hendricks')).toBeTruthy();
  });

  it('says that a tab could not be loaded when the tab before it had rows', async () => {
    api.getApplications.mockImplementation(async (tab: string) => {
      if (tab === 'approved') throw new Error('Network down');
      return [rows[0]];
    });
    renderAt();
    await screen.findByText('Nadia Hendricks');
    openTab(/Approved/);
    await screen.findByText('Unable to load applications');
    expect(screen.queryByText(/No approved/)).toBeNull();
    openTab(/Pending review/);
    await screen.findByText('Nadia Hendricks');
    expect(screen.queryByText('Unable to load applications')).toBeNull();
  });

  it('keeps the rows on the screen when only a refresh of them fails', async () => {
    api.getApplications.mockResolvedValueOnce([rows[0]]).mockRejectedValue(new Error('Offline'));
    renderAt();
    await screen.findByText('Nadia Hendricks');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Failed to load applications'));
    expect(screen.getByText('Nadia Hendricks')).toBeTruthy();
  });

  it('retries a failed list and reloads both the rows and counts', async () => {
    api.getApplications.mockRejectedValueOnce(new Error('Network down'));
    api.getStats.mockRejectedValueOnce(new Error('Network down'));
    renderAt();
    await screen.findByText('Unable to load applications');
    expect(toastError).toHaveBeenCalledWith("Couldn't load the application counts");
    click('Try again');
    await screen.findByText('Nadia Hendricks');
    expect(screen.getByRole('tab', { name: /Pending review/ }).textContent).toContain('183');
    expect(screen.queryByText('Unable to load applications')).toBeNull();
  });
});
