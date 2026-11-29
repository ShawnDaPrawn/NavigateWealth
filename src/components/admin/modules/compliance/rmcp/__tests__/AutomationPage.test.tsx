import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { RmcpConfig } from '../../../../../../shared/compliance';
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
    complianceApi: { rmcp: vi.fn(), saveDraft: vi.fn(), startDueReviews: vi.fn() },
  };
});

const api = vi.mocked(complianceApi);
const NOT_AUTOMATIC = 'Recorded in the RMCP; not automatic yet';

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

    // Honest labels: only the lead time and copying answers are acted on today.
    expect(screen.getAllByText(NOT_AUTOMATIC)).toHaveLength(9);
    expect(screen.getByText('Used each time due reviews are started')).toBeTruthy();
    expect(screen.getByText('Applied when a review draft is started')).toBeTruthy();
    expect(screen.getByText(/There is no\s+background schedule yet/)).toBeTruthy();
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
