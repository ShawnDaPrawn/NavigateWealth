import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { NightlyHeartbeat, RmcpConfig } from '../../../../../../shared/compliance';
import { complianceApi, type RmcpState } from '../../api';
import { AutomationPage } from '../AutomationPage';
import {
  button,
  click,
  draftConfig,
  liveConfig,
  liveState,
  makePages,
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
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      saveDraft: vi.fn(),
      startDueReviews: vi.fn(),
      screeningHistory: vi.fn(),
      runNightly: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);
const NOT_AUTOMATIC = 'Recorded in the RMCP; not automatic yet';

function heartbeat(over: Partial<NightlyHeartbeat> = {}): NightlyHeartbeat {
  return {
    startedAt: '2026-11-29T10:00:00.000Z',
    finishedAt: '2026-11-29T10:00:05.000Z',
    trigger: 'Scheduled',
    errors: ['Sending the digest: provider down'],
    summary: {
      reviewDrafts: { created: 1, numbers: ['RR-2026-0009'], note: '' },
      rescreen: {
        screened: 120,
        alerts: 2,
        completed: [],
        remaining: [{ listName: 'Commercial PEP list', screened: 120, total: 1400 }],
        note: '',
      },
      staleLists: [{ name: 'FIC sanctions list', state: 'stale', days: 120 }],
      digest: { sent: true, recipients: 2, note: '' },
    },
    ...over,
  };
}

async function setup(state: RmcpState = liveState()) {
  api.rmcp.mockResolvedValue(state);
  const pages = makePages();
  renderScreen(<AutomationPage pages={pages} />);
  await screen.findByRole('heading', { name: 'Start due reviews now' });
  return pages;
}

const toggle = (name: string | RegExp) => screen.getByRole('switch', { name });

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit', 'delete', 'approve'];
  api.saveDraft.mockImplementation(async (config: RmcpConfig) => config);
  api.screeningHistory.mockResolvedValue({ runs: [], nightly: null });
});

describe('AutomationPage', () => {
  it('shows every setting of the live version and says which ones the system acts on', async () => {
    const live = liveConfig();
    await setup(liveState({ live }));
    expect(screen.getByText('These are the settings of live version 1.0.')).toBeTruthy();
    expect(screen.getByText(/takes effect when\s+the draft is approved/)).toBeTruthy();

    const a = live.automation;
    expect(screen.getByLabelText(/Create the draft report this many days/)).toHaveProperty(
      'value',
      String(a.draftLeadDays),
    );
    expect(screen.getByLabelText('Screen staff members every (months)')).toHaveProperty(
      'value',
      String(live.settings.staffScreeningMonths),
    );
    expect(
      screen.getByLabelText(/Tell the compliance officer when a report is this/),
    ).toHaveProperty('value', String(a.escalateOverdueDays));
    const checked = (name: string | RegExp) => toggle(name).getAttribute('aria-checked') === 'true';
    expect(checked(/Screen every client and staff member again/)).toBe(a.rescreenOnListChange);
    expect(checked('Name, ID number or nationality')).toBe(a.triggers.identity);
    expect(checked('Home address or country of tax residence')).toBe(a.triggers.address);
    expect(checked(/Client declares they are politically exposed/)).toBe(a.triggers.declarations);
    expect(checked('An adviser flags unusual behaviour')).toBe(a.triggers.adviserFlag);
    expect(checked('Copy the last report’s answers into the draft')).toBe(a.copyLastAnswers);
    expect(checked('Add a task to the adviser’s to-do list')).toBe(a.createAdviserTask);
    expect(checked(/Do not allow an application to be approved/)).toBe(
      a.blockApprovalWithoutReport,
    );

    // Honest labels: the lead time, re-screening after a list changes and
    // copying answers are acted on. Everything else still only records.
    expect(screen.getAllByText(NOT_AUTOMATIC)).toHaveLength(8);
    expect(screen.getByText('Used each night, and each time due reviews are started')).toBeTruthy();
    expect(screen.getByText('Nightly at 01:30 South African time')).toBeTruthy();
    expect(screen.getByText('Applied when a review draft is started')).toBeTruthy();
    expect(screen.queryByText(/no\s+background schedule/)).toBeNull();
    expect(screen.getByText(/by the nightly job at 01:30 South African time/)).toBeTruthy();
    expect(screen.getByText(/Lists are still uploaded by a person/)).toBeTruthy();
    expect(
      screen.getByText(/Individual clients: Low every 36 months, Medium every 24/),
    ).toBeTruthy();
  });

  it('saves changes through the draft, numbered as the next version', async () => {
    const live = liveConfig();
    const pages = await setup(liveState({ live }));
    fireEvent.click(toggle('Copy the last report’s answers into the draft'));
    fireEvent.click(toggle('Add a task to the adviser’s to-do list'));
    fireEvent.click(toggle(/Screen every client and staff member again/));
    fireEvent.click(toggle('Name, ID number or nationality'));
    fireEvent.click(toggle(/Do not allow an application to be approved/));
    type(screen.getByLabelText(/Create the draft report this many days/), '45');
    type(screen.getByLabelText(/Tell the compliance officer when a report is this/), '999');
    type(screen.getByLabelText('Screen staff members every (months)'), '6');

    expect(
      screen.getByText(/You are looking at draft version 1.1. Version 1.0 is what runs/),
    ).toBeTruthy();
    expect(screen.getByText(/Saving adds them to draft version 1.1/)).toBeTruthy();
    expect(api.saveDraft).not.toHaveBeenCalled();

    click('Save draft');
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(1));
    const sent = api.saveDraft.mock.calls[0][0];
    expect(sent.version).toBe('1.1');
    expect(sent.status).toBe('draft');
    expect(sent.automation).toEqual({
      ...live.automation,
      copyLastAnswers: !live.automation.copyLastAnswers,
      createAdviserTask: !live.automation.createAdviserTask,
      rescreenOnListChange: !live.automation.rescreenOnListChange,
      blockApprovalWithoutReport: !live.automation.blockApprovalWithoutReport,
      draftLeadDays: 45,
      escalateOverdueDays: 180,
      triggers: { ...live.automation.triggers, identity: !live.automation.triggers.identity },
    });
    expect(sent.settings.staffScreeningMonths).toBe(6);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Saved to draft version 1.1. Approve it to make it apply.',
      ),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull());

    click('Open Configuration');
    expect(pages.openRmcp).toHaveBeenCalledWith('config', 'versions');
  });

  it('reports a failed save and can discard the changes instead', async () => {
    api.saveDraft.mockRejectedValue(new Error('Not allowed'));
    await setup();
    const copy = toggle('Copy the last report’s answers into the draft');
    const before = copy.getAttribute('aria-checked');
    fireEvent.click(copy);
    click('Save draft');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not allowed'));
    expect(button('Save draft')).toBeTruthy();

    click('Discard changes');
    let confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(button('Save draft')).toBeTruthy();

    click('Discard changes');
    confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull());
    expect(
      toggle('Copy the last report’s answers into the draft').getAttribute('aria-checked'),
    ).toBe(before);
  });

  it('edits a saved draft and links to Configuration to approve it', async () => {
    const pages = await setup(liveState({ draft: draftConfig() }));
    expect(screen.getByText(/You are looking at draft version 1.1/)).toBeTruthy();
    click('Open Configuration to approve');
    expect(pages.openRmcp).toHaveBeenCalledWith('config', 'versions');
    click('Change review intervals in Configuration');
    expect(pages.openRmcp).toHaveBeenCalledWith('config', 'ratings');
  });

  it('asks before leaving with unsaved changes', async () => {
    const pages = await setup();
    fireEvent.click(toggle('An adviser flags unusual behaviour'));
    click('Change review intervals in Configuration');
    const leave = await screen.findByRole('alertdialog');
    expect(
      within(leave).getByText('You have unsaved changes to the automation settings.'),
    ).toBeTruthy();
    expect(pages.openRmcp).not.toHaveBeenCalled();
    fireEvent.click(within(leave).getByRole('button', { name: /Save & Leave/ }));
    await waitFor(() => expect(pages.openRmcp).toHaveBeenCalledWith('config', 'ratings'));
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
  });

  it('starts due reviews and reports how many started', async () => {
    api.startDueReviews.mockResolvedValue({ created: 2 });
    await setup();
    click('Start due reviews now');
    expect(
      (await screen.findByText(/2 review drafts started\. Find them under Reports/)).tagName,
    ).toBe('P');
    expect(toast.success).toHaveBeenCalledWith('2 review drafts started');
    expect(api.startDueReviews).toHaveBeenCalledTimes(1);

    api.startDueReviews.mockResolvedValue({ created: 1 });
    click('Start due reviews now');
    expect(await screen.findByText(/1 review draft started\. Find it under Reports/)).toBeTruthy();

    api.startDueReviews.mockResolvedValue({ created: 0 });
    click('Start due reviews now');
    expect(await screen.findByText('No reviews are due. Nothing was started.')).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith('No reviews are due');
  });

  it('reports a failure to start reviews', async () => {
    api.startDueReviews.mockRejectedValue(new Error('Server is busy'));
    await setup();
    click('Start due reviews now');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Server is busy'));
    expect(screen.queryByText(/Nothing was started/)).toBeNull();
  });

  it('cannot start reviews before the RMCP is approved', async () => {
    await setup({ live: null, draft: draftConfig({ version: '1.0' }), versions: [] });
    expect(
      screen.getByText('The RMCP has not been approved yet, so none of this applies yet.'),
    ).toBeTruthy();
    expect(button('Start due reviews now')).toHaveProperty('disabled', true);
    expect(screen.getByText('Reviews can start once the RMCP is approved.')).toBeTruthy();
  });

  it('is read-only without permission to edit, and hides the start button without create', async () => {
    allowed = ['view'];
    await setup();
    expect(screen.getByText('You can read these settings but not change them.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start due reviews now' })).toBeNull();
    for (const control of screen.getAllByRole('switch')) {
      expect(control).toHaveProperty('disabled', true);
    }
    expect(screen.getByLabelText(/Create the draft report this many days/)).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('says the nightly job has not run, and that it needs scheduling', async () => {
    await setup();
    const notice = (await screen.findByText('The nightly job has not run yet.')).closest('div')!;
    expect(notice.textContent).toContain(
      'only runs once the operator has applied the scheduling migration',
    );
    expect(notice.textContent).toContain('You can run it by hand with “Run now”.');
    expect(screen.getByText(/Runs every night at 01:30 South African time/)).toBeTruthy();
    expect(screen.getByText(/Emails the people who approve in Compliance one digest/)).toBeTruthy();
  });

  it('shows what the last nightly run did, and any step that failed', async () => {
    api.screeningHistory.mockResolvedValue({ runs: [], nightly: heartbeat() });
    await setup();
    const last = await screen.findByLabelText('Last nightly run');
    expect(last.textContent).toContain('Last ran 29 Nov 2026');
    expect(last.textContent).toContain('Started by: Scheduled.');
    const lines = within(last)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(lines).toEqual([
      '1 review draft started: RR-2026-0009.',
      '120 people screened again, 2 possible matches raised.',
      'Screening against Commercial PEP list is part-way: 120 of 1 400 people. It carries on by itself.',
      'FIC sanctions list is 120 days old.',
      'Digest emailed to 2 people.',
    ]);
    expect(within(last).getByRole('alert').textContent).toContain(
      'One step failed. The other steps still ran. Sending the digest: provider down',
    );
    expect(screen.queryByText('The nightly job has not run yet.')).toBeNull();
  });

  it('lets an approver run the nightly job now', async () => {
    api.runNightly.mockResolvedValue(heartbeat({ errors: [] }));
    await setup();
    click('Run now');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The nightly job ran'));
    expect(api.runNightly).toHaveBeenCalledTimes(1);
    // Everything in Compliance is read again, the heartbeat included.
    await waitFor(() => expect(api.screeningHistory).toHaveBeenCalledTimes(2));

    api.runNightly.mockResolvedValue(heartbeat());
    click('Run now');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The nightly job ran, but a step failed. See below.',
      ),
    );
    api.runNightly.mockRejectedValue(new Error('Only the key individual can do this.'));
    click('Run now');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Only the key individual can do this.'),
    );
  });

  it('hides “Run now” from someone who does not approve', async () => {
    allowed = ['view', 'create', 'edit'];
    await setup();
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull();
    const notice = (await screen.findByText('The nightly job has not run yet.')).closest('div')!;
    expect(notice.textContent).not.toContain('Run now');
  });

  it('says so when the last run cannot be loaded', async () => {
    api.screeningHistory.mockRejectedValue(new Error('offline'));
    await setup();
    expect(await screen.findByText('The last run could not be loaded.')).toBeTruthy();
  });

  it('says the settings could not be loaded and retries', async () => {
    api.rmcp.mockRejectedValue(new Error('offline'));
    renderScreen(<AutomationPage pages={makePages()} />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The automation settings could not be loaded.',
    );
    api.rmcp.mockResolvedValue(liveState());
    click('Try again');
    await screen.findByRole('heading', { name: 'Start due reviews now' });
  });
});
