import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import type { RmcpConfig } from '../../../../../../shared/compliance';
import { complianceApi, type RmcpState } from '../../api';
import { ConfigPage } from '../ConfigPage';
import {
  button,
  click,
  draftConfig,
  liveConfig,
  liveState,
  makePages,
  makePerson,
  peopleResult,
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
vi.mock('../../subjects', () => ({
  usePeople: () =>
    peopleResult([makePerson(), makePerson({ id: 's1', kind: 'staff', name: 'Sam Staff' })]),
}));
vi.mock('../../api', async (original) => {
  const actual = await original<typeof import('../../api')>();
  return {
    ...actual,
    complianceApi: {
      rmcp: vi.fn(),
      rmcpVersion: vi.fn(),
      saveDraft: vi.fn(),
      discardDraft: vi.fn(),
      approveDraft: vi.fn(),
      reports: vi.fn(),
    },
  };
});

const api = vi.mocked(complianceApi);

function setup(state: RmcpState, path?: string) {
  api.rmcp.mockResolvedValue(state);
  const pages = makePages();
  renderScreen(<ConfigPage pages={pages} />, path);
  return pages;
}

const strip = () => screen.getByRole('region', { name: 'Version on screen' });
const rail = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('navigation', { name: 'Configuration sections' })).getByRole('button', {
      name: new RegExp('^' + name),
    }),
  );

/** Open the working copy and change one field, so there is something to save. */
async function makeDirty() {
  click('Edit');
  rail('Roles and training');
  type(screen.getByLabelText('Compliance officer'), 'Nomsa Dlamini');
  await screen.findByText('Unsaved changes');
}

beforeEach(() => {
  vi.clearAllMocks();
  allowed = ['view', 'create', 'edit', 'delete', 'approve'];
  api.reports.mockResolvedValue([]);
});

describe('ConfigPage: the version on screen', () => {
  it('shows the live version with who approved it, and nothing editable until Edit', async () => {
    setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    expect(within(strip()).getByText('Live')).toBeTruthy();
    expect(within(strip()).getByText(/Approved by Shawn Francisco on 1 Oct 2026/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve and make live' })).toBeNull();

    rail('Roles and training');
    expect(screen.getByLabelText('Compliance officer')).toHaveProperty('disabled', true);
  });

  it('before the first approval says nothing is live and reports cannot start', async () => {
    setup({ live: null, draft: draftConfig({ version: '1.0' }), versions: [] });
    await screen.findByRole('heading', { name: 'Version 1.0' });
    expect(within(strip()).getByText('Never approved')).toBeTruthy();
    expect(
      within(strip()).getByText(/Nothing is live yet.*Risk reports cannot start until it is/),
    ).toBeTruthy();
    // There is no live version to go back to, so the draft cannot be discarded.
    expect(screen.queryByRole('button', { name: 'Discard draft' })).toBeNull();
    // The seeded draft is editable straight away.
    rail('Roles and training');
    expect(screen.getByLabelText('Compliance officer')).toHaveProperty('disabled', false);
  });

  it('approves the first version after asking what changed and explaining s42(2B)', async () => {
    api.approveDraft.mockResolvedValue(liveConfig());
    setup({ live: null, draft: draftConfig({ version: '1.0' }), versions: [] });
    await screen.findByRole('heading', { name: 'Version 1.0' });
    click('Approve and make live');

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Approve version 1.0?' })).toBeTruthy();
    expect(within(dialog).getByText(/Section 42\(2B\) of the Financial Intelligence/)).toBeTruthy();
    expect(within(dialog).getByText(/first live version, and risk reports can start/)).toBeTruthy();
    const submit = within(dialog).getByRole('button', { name: 'Approve version 1.0' });
    expect(submit).toHaveProperty('disabled', true);

    type(within(dialog).getByLabelText('What changed'), '  Starting rules.  ');
    expect(submit).toHaveProperty('disabled', true);
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(submit);

    await waitFor(() => expect(api.approveDraft).toHaveBeenCalled());
    expect(api.approveDraft.mock.calls[0][0]).toBe('Starting rules.');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Version 1.0 is live'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows the error when approval is refused, and can be cancelled', async () => {
    api.approveDraft.mockRejectedValue(new Error('Weights changed since you looked'));
    setup(liveState({ draft: draftConfig() }));
    await screen.findByRole('heading', { name: 'Version 1.1' });
    expect(within(strip()).getByText('Draft with unapproved changes')).toBeTruthy();
    expect(within(strip()).getByText(/Version 1.0, approved by Shawn Francisco/)).toBeTruthy();

    click('Approve and make live');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/New reports use version 1.1 straight away/)).toBeTruthy();
    type(within(dialog).getByLabelText('What changed'), 'Raised a weight');
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve version 1.1' }));
    expect(await within(dialog).findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Weights changed since you looked'),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('lists why an invalid draft cannot be approved and disables approval', async () => {
    const draft = draftConfig();
    draft.frameworks.individual.factors[0].weight += 5;
    draft.settings.retentionYears = 3;
    setup(liveState({ draft }));
    await screen.findByRole('heading', { name: 'Version 1.1' });
    expect(within(strip()).getByText('Cannot be approved yet:')).toBeTruthy();
    expect(within(strip()).getByText(/Individual clients: weights add up to 105%/)).toBeTruthy();
    expect(within(strip()).getByText(/at least 5 years/)).toBeTruthy();
    expect(button('Approve and make live')).toHaveProperty('disabled', true);
    expect(button('Approve and make live')).toHaveProperty(
      'title',
      'Fix the problems listed first',
    );

    rail('Versions and approval');
    expect(screen.getByText(/Fix these before the version can be approved/)).toBeTruthy();
  });

  it('truncates a long list of problems', async () => {
    const draft = draftConfig();
    for (const kind of ['individual', 'staff', 'company', 'trust'] as const) {
      draft.frameworks[kind].factors[0].weight += 1;
      draft.frameworks[kind].mediumFrom = 0;
    }
    setup(liveState({ draft }));
    await screen.findByRole('heading', { name: 'Version 1.1' });
    expect(within(strip()).getByText('and 4 more')).toBeTruthy();
  });

  it('discards a saved draft after confirming', async () => {
    api.discardDraft.mockResolvedValue({ ok: true });
    setup(liveState({ draft: draftConfig() }));
    await screen.findByRole('heading', { name: 'Version 1.1' });
    click('Discard draft');
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('Delete draft version 1.1?')).toBeTruthy();
    expect(within(confirm).getByText(/Version 1.0 stays live/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete draft' }));
    await waitFor(() => expect(api.discardDraft).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Draft deleted'));
  });

  it('keeps the draft when the confirmation is cancelled, and reports a failed delete', async () => {
    api.discardDraft.mockRejectedValue(new Error('Could not delete'));
    setup(liveState({ draft: draftConfig() }));
    await screen.findByRole('heading', { name: 'Version 1.1' });
    click('Discard draft');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.discardDraft).not.toHaveBeenCalled();

    click('Discard draft');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete draft' }),
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not delete'));
  });

  it('says the configuration could not be loaded and retries', async () => {
    api.rmcp.mockRejectedValue(new Error('offline'));
    renderScreen(<ConfigPage pages={makePages()} />);
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('The configuration could not be loaded.'),
    );
    api.rmcp.mockResolvedValue(liveState());
    click('Try again');
    await screen.findByRole('heading', { name: 'Version 1.0' });
  });
});

describe('ConfigPage: editing', () => {
  it('Edit opens a working copy numbered as the next version; Stop editing closes it', async () => {
    setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    click('Edit');
    expect(screen.getByRole('heading', { name: 'Version 1.1' })).toBeTruthy();
    expect(within(strip()).getByText('Draft with unapproved changes')).toBeTruthy();
    click('Stop editing');
    expect(screen.getByRole('heading', { name: 'Version 1.0' })).toBeTruthy();
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it('keeps changes local until Save draft, then saves the whole configuration', async () => {
    api.saveDraft.mockImplementation(async (config: RmcpConfig) => config);
    setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    await makeDirty();
    expect(api.saveDraft).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Saving creates draft version 1.1, which must be approved/),
    ).toBeTruthy();

    click('Save draft');
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(1));
    const sent = api.saveDraft.mock.calls[0][0];
    expect(sent.version).toBe('1.1');
    expect(sent.status).toBe('draft');
    expect(sent.approvedBy).toBe('');
    expect(sent.settings.complianceOfficer).toBe('Nomsa Dlamini');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Draft version 1.1 saved'));
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull());
  });

  it('reports a failed save and keeps the changes', async () => {
    api.saveDraft.mockRejectedValue(new Error('Not allowed'));
    setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    await makeDirty();
    click('Save draft');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not allowed'));
    expect(screen.getByLabelText('Compliance officer')).toHaveProperty('value', 'Nomsa Dlamini');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
  });

  it('discards unsaved changes after confirming', async () => {
    setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    await makeDirty();
    click('Discard changes');
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/goes back to live version 1.0/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull());
    expect(screen.getByRole('heading', { name: 'Version 1.0' })).toBeTruthy();
  });

  it('must save before approving a draft with unsaved changes', async () => {
    setup(liveState({ draft: draftConfig() }));
    await screen.findByRole('heading', { name: 'Version 1.1' });
    rail('Roles and training');
    type(screen.getByLabelText('Compliance officer'), 'Nomsa Dlamini');
    await screen.findByText('Unsaved changes');
    expect(button('Approve and make live')).toHaveProperty('disabled', true);
    expect(button('Approve and make live')).toHaveProperty('title', 'Save your changes first');

    click('Discard changes');
    const confirm = await screen.findByRole('alertdialog');
    expect(
      within(confirm).getByText(/back to draft version 1.1 as it was last saved/),
    ).toBeTruthy();
  });

  it('asks before leaving with unsaved changes: stay, discard, or save and leave', async () => {
    api.saveDraft.mockImplementation(async (config: RmcpConfig) => config);
    const pages = setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    await makeDirty();

    click('Open the training register');
    let leave = await screen.findByRole('alertdialog');
    expect(
      within(leave).getByText('You have unsaved changes to the RMCP configuration.'),
    ).toBeTruthy();
    fireEvent.click(within(leave).getByRole('button', { name: 'Stay on Page' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(pages.openRegister).not.toHaveBeenCalled();

    click('Open the staff screening register');
    leave = await screen.findByRole('alertdialog');
    fireEvent.click(within(leave).getByRole('button', { name: /Save & Leave/ }));
    await waitFor(() => expect(pages.openRegister).toHaveBeenCalledWith('staff-screening'));
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
  });

  it('leaves without saving when the changes are discarded', async () => {
    const pages = setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    await makeDirty();
    rail('The programme');
    fireEvent.click(screen.getByRole('button', { name: /Set up in Screening lists/ }));
    const leave = await screen.findByRole('alertdialog');
    fireEvent.click(within(leave).getByRole('button', { name: 'Discard Changes' }));
    await waitFor(() => expect(pages.openRmcp).toHaveBeenCalledWith('lists'));
    expect(api.saveDraft).not.toHaveBeenCalled();
  });

  it('stays when saving fails on the way out', async () => {
    api.saveDraft.mockRejectedValue(new Error('Not allowed'));
    const pages = setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    await makeDirty();
    click('Open the training register');
    const leave = await screen.findByRole('alertdialog');
    fireEvent.click(within(leave).getByRole('button', { name: /Save & Leave/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not allowed'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(pages.openRegister).not.toHaveBeenCalled();
  });
});

describe('ConfigPage: permissions', () => {
  it('is read-only without permission to edit', async () => {
    allowed = ['view'];
    setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    expect(screen.getByText('You can read the configuration but not change it.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    rail('Business risk assessment');
    expect(screen.queryByRole('button', { name: 'Add area' })).toBeNull();
  });

  it('lets an editor change a draft but not approve it', async () => {
    allowed = ['view', 'edit'];
    setup(liveState({ draft: draftConfig() }));
    await screen.findByRole('heading', { name: 'Version 1.1' });
    expect(screen.getByText('This draft is waiting for approval.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve and make live' })).toBeNull();
    expect(button('Discard draft')).toHaveProperty('disabled', false);
    rail('Versions and approval');
    expect(
      screen.getByText('Only a person who may approve in Compliance can make this version live.'),
    ).toBeTruthy();
  });
});

describe('ConfigPage: sections', () => {
  it('opens the section named in the address and walks the whole rail', async () => {
    const pages = setup(liveState(), '/admin?module=compliance&csec=ratings');
    expect(await screen.findByRole('heading', { name: 'Ratings' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What each rating requires' })).toBeTruthy();

    rail('The programme');
    expect(
      screen.getByRole('heading', { name: 'What the law says the programme must cover' }),
    ).toBeTruthy();
    rail('Business risk assessment');
    expect(screen.getByRole('heading', { name: 'Business risk assessment' })).toBeTruthy();
    rail('Questions and scoring');
    expect(screen.getByRole('heading', { name: 'Individual clients' })).toBeTruthy();
    rail('Override rules');
    expect(screen.getByRole('heading', { name: 'Override rules' })).toBeTruthy();
    rail('Test a profile');
    expect(screen.getByRole('heading', { name: 'Test a profile' })).toBeTruthy();
    rail('Reporting and records');
    expect(
      screen.getByRole('heading', { name: 'Reports to the Financial Intelligence Centre' }),
    ).toBeTruthy();
    rail('Roles and training');
    expect(screen.getByRole('heading', { name: 'Who is responsible' })).toBeTruthy();
    click('Open the training register');
    expect(pages.openRegister).toHaveBeenCalledWith('training');
    rail('Versions and approval');
    expect(screen.getByRole('heading', { name: 'Version history' })).toBeTruthy();
  });

  it('switches account type, with every framework in use by default', async () => {
    setup(liveState(), '/admin?module=compliance&csec=factors');
    await screen.findByRole('heading', { name: 'Individual clients' });
    expect(screen.getByText('In use')).toBeTruthy();
    const types = screen.getByRole('group', { name: 'Account type' });
    expect(
      within(types).getByRole('button', { name: 'Individual' }).getAttribute('aria-pressed'),
    ).toBe('true');

    fireEvent.click(within(types).getByRole('button', { name: 'Staff' }));
    expect(screen.getByRole('heading', { name: 'Staff members' })).toBeTruthy();

    fireEvent.click(within(types).getByRole('button', { name: 'Company' }));
    expect(screen.getByRole('heading', { name: 'Companies' })).toBeTruthy();
    expect(screen.getByText('In use')).toBeTruthy();
    fireEvent.click(within(types).getByRole('button', { name: 'Trust' }));
    expect(screen.getByRole('heading', { name: 'Trusts' })).toBeTruthy();
  });

  it('shows a framework stored as a draft, and switches it to live in the working copy', async () => {
    // A firm whose RMCP was approved before companies and trusts went live.
    const stored = liveConfig();
    stored.frameworks.company.status = 'draft';
    stored.frameworks.trust.status = 'draft';
    api.saveDraft.mockImplementation(async (config: RmcpConfig) => ({
      ...config,
      status: 'draft',
      version: '1.1',
    }));
    setup(liveState({ live: stored }), '/admin?module=compliance&csec=factors');
    await screen.findByRole('heading', { name: 'Individual clients' });
    const types = screen.getByRole('group', { name: 'Account type' });

    fireEvent.click(within(types).getByRole('button', { name: 'Company (draft)' }));
    expect(screen.getByText('Companies: this framework is a draft.')).toBeTruthy();
    expect(screen.getByText(/Reports cannot be started for companies while/)).toBeTruthy();
    // Read-only until the person chooses Edit.
    expect(screen.queryByRole('button', { name: 'Switch to live' })).toBeNull();

    click('Edit');
    click('Switch to live');
    expect(within(types).getByRole('button', { name: 'Company' })).toBeTruthy();
    expect(screen.getByText('In use')).toBeTruthy();
    await screen.findByText('Unsaved changes');

    click('Switch back to draft');
    expect(within(types).getByRole('button', { name: 'Company (draft)' })).toBeTruthy();
    click('Switch to live');

    click('Save draft');
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(1));
    const sent = api.saveDraft.mock.calls[0][0] as RmcpConfig;
    expect(sent.frameworks.company.status).toBe('live');
    expect(sent.frameworks.trust.status).toBe('draft');
  });

  it('jumps from the programme contents to the section that covers each part', async () => {
    const pages = setup(liveState());
    await screen.findByRole('heading', { name: 'Version 1.0' });
    fireEvent.click(screen.getByRole('button', { name: /Set up in Business risk assessment/ }));
    expect(screen.getByRole('heading', { name: 'Business risk assessment' })).toBeTruthy();
    rail('The programme');
    fireEvent.click(screen.getByRole('button', { name: /Set up in Automation/ }));
    expect(pages.openRmcp).toHaveBeenCalledWith('automation');
  });

  it('opens an old version read-only and returns to the current one', async () => {
    const old = liveConfig({ version: '0.9', status: 'replaced' });
    old.settings.complianceOfficer = 'Old Officer';
    api.rmcpVersion.mockResolvedValue(old);
    setup(liveState({ draft: draftConfig() }), '/admin?module=compliance&csec=versions');
    await screen.findByRole('heading', { name: 'Version history' });
    expect(screen.getByRole('heading', { name: 'Draft version 1.1' })).toBeTruthy();
    expect(screen.getByText('No summary written')).toBeTruthy();

    click('View version 0.9');
    expect(
      await screen.findByText('You are looking at version 0.9 as it was approved.'),
    ).toBeTruthy();
    expect(api.rmcpVersion.mock.calls[0][0]).toBe('0.9');
    expect(screen.queryByRole('region', { name: 'Version on screen' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Draft version 1.1' })).toBeNull();

    rail('Roles and training');
    const officer = await screen.findByLabelText('Compliance officer');
    expect(officer).toHaveProperty('value', 'Old Officer');
    expect(officer).toHaveProperty('disabled', true);

    click('Back to the current version');
    expect(screen.getByRole('region', { name: 'Version on screen' })).toBeTruthy();
    expect(screen.getByLabelText('Compliance officer')).toHaveProperty('disabled', false);
  });

  it('says when an old version cannot be loaded', async () => {
    api.rmcpVersion.mockRejectedValue(new Error('gone'));
    setup(liveState(), '/admin?module=compliance&csec=versions');
    await screen.findByRole('heading', { name: 'Version history' });
    click('View version 0.9');
    expect(await screen.findByText('Version 0.9 could not be loaded.')).toBeTruthy();
  });

  it('approves and deletes the draft from the Versions section too', async () => {
    api.discardDraft.mockResolvedValue({ ok: true });
    setup(liveState({ draft: draftConfig() }), '/admin?module=compliance&csec=versions');
    await screen.findByRole('heading', { name: 'Draft version 1.1' });
    expect(screen.getByText('The configuration adds up and can be approved.')).toBeTruthy();

    const card = screen.getByRole('heading', { name: 'Draft version 1.1' }).closest('.ds-card');
    fireEvent.click(
      within(card as HTMLElement).getByRole('button', { name: 'Approve and make live' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Approve version 1.1?' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    click('Delete draft');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete draft' }),
    );
    await waitFor(() => expect(api.discardDraft).toHaveBeenCalledTimes(1));
  });
});
