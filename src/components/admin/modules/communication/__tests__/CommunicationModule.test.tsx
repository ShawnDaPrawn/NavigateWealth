import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLocation, useNavigate } from 'react-router';
import { DataRouter } from '@/test/DataRouter';
import { act } from 'react';
import type { ActivityLogEntry, EmailTemplate } from '../types';

const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m), success: vi.fn() } }));
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true }),
}));

const logs: ActivityLogEntry[] = [
  {
    id: 'camp-1',
    timestamp: new Date('2026-11-09T08:00:00Z'),
    userId: 'u1',
    userName: 'Shawn Francisco',
    channel: 'email',
    recipientType: 'multiple',
    recipientCount: 3,
    subject: 'Your year-end planning checklist',
    messagePreview: 'Hi Elsa, as the tax year draws to a close…',
    messagePreviewFull: 'Hi Elsa, as the tax year draws to a close, here are three things.',
    attachmentCount: 0,
    status: 'completed',
    origin: 'campaign',
  },
];
const templates = [
  { id: 'welcome', name: 'Welcome email', subject: 'Welcome to Navigate Wealth', enabled: true },
] as unknown as EmailTemplate[];

const api = vi.hoisted(() => ({
  getHistoryPage: vi.fn(),
  findHistoryEntry: vi.fn(),
  getDeliveries: vi.fn(),
  cancelCampaign: vi.fn(),
  getAllTemplates: vi.fn(),
  toggleTemplate: vi.fn(),
}));
vi.mock('../api', () => ({ communicationApi: api }));

vi.mock('../components/steps/Step1Recipients', () => ({
  Step1Recipients: (props: { onNext: () => void }) => (
    <div>
      <p>recipients step</p>
      <button onClick={props.onNext}>Continue to message</button>
    </div>
  ),
}));
vi.mock('../components/steps/Step2Compose', () => ({
  Step2Compose: (props: {
    onNext: () => void;
    draft: { bodyHtml: string };
    updateDraft: (change: { bodyHtml: string }) => void;
  }) => (
    <div>
      <p>message step</p>
      <textarea
        aria-label="Message"
        value={props.draft.bodyHtml}
        onChange={(event) => props.updateDraft({ bodyHtml: event.target.value })}
      />
      <button onClick={props.onNext}>Continue to review</button>
    </div>
  ),
}));
vi.mock('../components/steps/Step3Review', () => ({
  Step3Review: (props: { onViewHistory?: () => void; onSent?: () => void }) => (
    <div>
      <p>review step</p>
      <button onClick={props.onSent}>Send now</button>
      <button onClick={props.onViewHistory}>View in History</button>
    </div>
  ),
}));
vi.mock('../components/EmailTemplateEditor', async () => {
  const { useUnfinishedWork } = await import('../../../../shared/unsaved-changes');
  return {
    // Like the real one it asks before it is left with something changed. Nothing is here.
    EmailTemplateEditor: (props: { templateId: string; onBack: () => void }) => {
      const { leaveDialog } = useUnfinishedWork({ unfinished: false, message: 'Not saved.' });
      return (
        <div>
          <h1>editing {props.templateId}</h1>
          <button onClick={props.onBack}>Back to transactional emails</button>
          {leaveDialog}
        </div>
      );
    },
  };
});
vi.mock('../components/GlobalFooterEditor', () => ({
  GlobalFooterEditor: (props: { onBack: () => void }) => (
    <div>
      <h1>Global email footer</h1>
      <button onClick={props.onBack}>Back to transactional emails</button>
    </div>
  ),
}));

import { UnsavedChangesRegistryProvider } from '../../../../shared/unsaved-changes';
import { CommunicationModule } from '../CommunicationModule';
import { BreadcrumbContext } from '../../../layout/page/breadcrumbContext';

beforeEach(() => {
  toastError.mockReset();
  api.getHistoryPage.mockResolvedValue({
    entries: logs,
    total: 1,
    senderOptions: [],
    kindOptions: [],
  });
  api.findHistoryEntry.mockResolvedValue(null);
  api.getAllTemplates.mockResolvedValue(templates);
});
afterEach(() => cleanup());

let goTo: (url: string) => void = () => undefined;
function Location() {
  const navigate = useNavigate();
  goTo = (url) => void navigate(url);
  return <output data-testid="search">{useLocation().search}</output>;
}

function renderAt(url = '/admin?module=communication') {
  render(
    <UnsavedChangesRegistryProvider>
      <DataRouter initialEntries={[url]}>
        <CommunicationModule />
        <Location />
      </DataRouter>
    </UnsavedChangesRegistryProvider>,
  );
}

const search = () => screen.getByTestId('search').textContent;

describe('Communication module', () => {
  it('shows the page header, the three tabs and the wizard on Compose', () => {
    renderAt();
    expect(screen.getByRole('heading', { level: 1, name: 'Communication' })).toBeDefined();
    expect(screen.queryByText('Communication Centre')).toBeNull();
    for (const name of ['Compose', 'History', 'Transactional emails']) {
      expect(screen.getByRole('tab', { name })).toBeDefined();
    }
    expect(screen.getByRole('tab', { name: 'Compose' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('recipients step')).toBeDefined();
  });

  it('keeps the tab in the address', async () => {
    renderAt();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }));
    await screen.findByText('Your year-end planning checklist');
    expect(search()).toBe('?module=communication&tab=history');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Compose' }));
    await screen.findByText('recipients step');
    expect(search()).toBe('?module=communication');
  });

  it('opens the tab named in the address', async () => {
    renderAt('/admin?module=communication&tab=transactional');
    expect(await screen.findByText('Welcome email')).toBeDefined();
    expect(
      screen.getByRole('tab', { name: 'Transactional emails' }).getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('keeps the wizard step and draft when switching tabs', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to message' }));
    expect(screen.getByText('message step')).toBeDefined();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }));
    await screen.findByText('Your year-end planning checklist');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Compose' }));
    expect(await screen.findByText('message step')).toBeDefined();
  });

  it('asks before a message that was not sent is lost, and not when only the tab changes', async () => {
    renderAt();
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const write = (value: string) =>
      fireEvent.change(screen.getByLabelText('Message'), { target: { value } });
    const openClients = () => act(async () => goTo('/admin?module=clients'));
    press('Continue to message');
    // What an empty editor holds is no message.
    write('<p><br></p>');
    await openClients();
    expect(search()).toBe('?module=clients');
    await act(async () => goTo('/admin?module=communication'));

    write('<p>Your yearly review</p>');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }));
    await screen.findByText('Your year-end planning checklist');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Compose' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Message').value).toContain('yearly review');

    await openClients();
    expect(screen.getByRole('alertdialog').textContent).toContain('has not been sent');
    expect(search()).toBe('?module=communication');
    press('Stay on Page');
    press('Continue to review');
    press('Send now');
    await openClients();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(search()).toBe('?module=clients');
  });

  it('asks about the message also while the wording of an email is open in front of it', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to message' }));
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '<p>Your review</p>' } });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Transactional emails' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Welcome email' }));
    await screen.findByRole('heading', { level: 1, name: 'editing welcome' });

    await act(async () => goTo('/admin?module=clients'));
    expect(screen.getByRole('alertdialog').textContent).toContain('has not been sent');
    expect(search()).toBe('?module=communication&tab=transactional&edit=welcome');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Discard Changes' })));
    expect(search()).toBe('?module=clients');
  });

  it('goes to History from the sent screen and starts a new message', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to message' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue to review' }));
    fireEvent.click(screen.getByRole('button', { name: 'View in History' }));
    await screen.findByText('Your year-end planning checklist');
    expect(search()).toBe('?module=communication&tab=history');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Compose' }));
    expect(await screen.findByText('recipients step')).toBeDefined();
  });
});

describe('Communication history', () => {
  it('counts the messages once they have been read', async () => {
    let answer: (page: unknown) => void = () => {};
    api.getHistoryPage.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderAt('/admin?module=communication&tab=history');
    expect(await screen.findByRole('button', { name: 'Refresh' })).toBeDefined();
    expect(screen.queryByText(/communications? found/)).toBeNull();
    answer({ entries: logs, total: 1, senderOptions: [], kindOptions: [] });
    expect(await screen.findByText('1 communication found')).toBeDefined();
  });

  it('opens a message as a page with its own address, not a side panel', async () => {
    renderAt('/admin?module=communication&tab=history');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open details: Your year-end planning checklist' }),
    );
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Your year-end planning checklist',
      }),
    ).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Communication' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'History' })).toBeNull();
    expect(screen.getByText(/here are three things/)).toBeDefined();
    expect(search()).toBe('?module=communication&tab=history&message=camp-1');

    fireEvent.click(screen.getByRole('button', { name: 'Back to history' }));
    await screen.findByRole('heading', { level: 1, name: 'Communication' });
    expect(screen.getByRole('tab', { name: 'History' }).getAttribute('aria-selected')).toBe('true');
    expect(search()).toBe('?module=communication&tab=history');
  });

  it('opens the message named in the address, and Back returns to the list', async () => {
    renderAt('/admin?module=communication&tab=history&message=camp-1');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Your year-end planning checklist' }),
    ).toBeDefined();

    act(() => goTo('/admin?module=communication&tab=history'));
    await screen.findByRole('heading', { level: 1, name: 'Communication' });
    expect(screen.getByText('Your year-end planning checklist')).toBeDefined();
  });

  it('opens an older message from the address even when it is not on the first page', async () => {
    api.findHistoryEntry.mockResolvedValue({
      ...logs[0],
      id: 'camp-old',
      subject: 'Budget speech highlights',
    });
    renderAt('/admin?module=communication&tab=history&message=camp-old');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Budget speech highlights' }),
    ).toBeDefined();
    expect(api.findHistoryEntry).toHaveBeenCalledWith('camp-old');
    expect(search()).toBe('?module=communication&tab=history&message=camp-old');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('shows when a scheduled message goes out and cancels it', async () => {
    api.getHistoryPage.mockResolvedValue({
      entries: [
        {
          ...logs[0],
          status: 'scheduled',
          scheduling: {
            type: 'scheduled',
            startDate: '2099-01-31T06:00:00.000Z',
            isRecurring: true,
            recurringFrequency: 'monthly',
          },
        },
      ],
      total: 1,
      senderOptions: [],
      kindOptions: [],
    });
    api.cancelCampaign.mockResolvedValue(undefined);
    renderAt(`/admin?module=communication&tab=history&message=${logs[0].id}`);
    expect(await screen.findByText('Sends on 31 January 2099 at 08:00')).toBeDefined();
    expect(screen.getByText('Repeats monthly until cancelled')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel this message' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel message' }));
    await waitFor(() => expect(api.cancelCampaign).toHaveBeenCalledWith(logs[0].id));
    expect(await screen.findByText('Cancelled')).toBeDefined();
  });

  it('says so when the message in the address is not in the list', async () => {
    renderAt('/admin?module=communication&tab=history&message=nope');
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Message not found in the history list'),
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Communication' })).toBeDefined();
    await waitFor(() => expect(search()).toBe('?module=communication&tab=history'));
  });
});

describe('Transactional emails', () => {
  it('opens a template editor as a page with its own address', async () => {
    renderAt('/admin?module=communication&tab=transactional');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Welcome email' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'editing welcome' })).toBeDefined();
    expect(screen.queryByRole('tab', { name: 'History' })).toBeNull();
    expect(search()).toBe('?module=communication&tab=transactional&edit=welcome');

    fireEvent.click(screen.getByRole('button', { name: 'Back to transactional emails' }));
    await screen.findByRole('heading', { level: 1, name: 'Communication' });
    await waitFor(() => expect(search()).toBe('?module=communication&tab=transactional'));
  });

  it('opens the global footer editor named in the address', async () => {
    renderAt('/admin?module=communication&tab=transactional&edit=footer');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Global email footer' }),
    ).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Communication' })).toBeNull();
  });

  it('says that the list did not load, and opens the email in the address once it has', async () => {
    api.getAllTemplates.mockRejectedValueOnce(new Error('down'));
    renderAt('/admin?module=communication&tab=transactional&edit=welcome');
    expect((await screen.findByRole('alert')).textContent).toContain(
      "Couldn't load the automatic emails",
    );
    expect(screen.queryByText('System notifications')).toBeNull();
    expect(toastError).not.toHaveBeenCalled(); // the email may well exist
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'editing welcome' })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when the template in the address does not exist', async () => {
    renderAt('/admin?module=communication&tab=transactional&edit=missing');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Email template not found'));
    await waitFor(() => expect(search()).toBe('?module=communication&tab=transactional'));
  });

  it('reads the history filters and page from the address and asks the server for them', async () => {
    renderAt('/admin?module=communication&tab=history&channel=email&status=failed&page=2&q=year');
    await waitFor(() =>
      expect(api.getHistoryPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          page: 2,
          channel: 'email',
          status: 'failed',
          search: 'year',
          recipientType: 'all',
          createdBy: 'all',
          origin: 'all',
        }),
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(search()).toBe('?module=communication&tab=history'));
  });

  it('sets the top-bar breadcrumb for the tab and an open template', async () => {
    const setTrail = vi.fn();
    render(
      <BreadcrumbContext.Provider value={{ trail: [], setTrail }}>
        <DataRouter initialEntries={['/admin?module=communication&tab=transactional&edit=welcome']}>
          <CommunicationModule />
        </DataRouter>
      </BreadcrumbContext.Provider>,
    );
    await waitFor(() =>
      expect(setTrail).toHaveBeenLastCalledWith([
        expect.objectContaining({ label: 'Transactional emails' }),
        { label: 'Welcome email' },
      ]),
    );
  });
});

describe('Automated emails in History', () => {
  const birthday: ActivityLogEntry = {
    id: 'delivery:pub-1',
    timestamp: new Date('2026-11-16T10:00:08Z'),
    userId: 'system',
    userName: 'System',
    channel: 'email',
    recipientType: 'multiple',
    recipientCount: 3,
    subject: 'New article: A bonus is not yours until it is paid',
    messagePreview: '',
    attachmentCount: 0,
    templateUsed: 'New article notification',
    status: 'partial',
    origin: 'automated',
    kind: 'publication_notification',
    deliveryGroupKey: 'publication:pub-1',
    stats: { sent: 2, failed: 1, total: 3 },
  };

  it('marks automated sends and opens one to its recipients, failures first', async () => {
    api.getHistoryPage.mockResolvedValue({
      entries: [birthday],
      total: 1,
      senderOptions: [],
      kindOptions: [
        {
          kind: 'publication_notification',
          label: 'New article notification',
          audience: 'client',
          sends: 21,
        },
      ],
    });
    api.getDeliveries.mockResolvedValue([
      {
        id: 'r1',
        createdAt: '2026-11-16T10:00:08Z',
        kind: 'publication_notification',
        recipient: 'ok@example.com',
        subject: 's',
        status: 'sent',
        error: null,
        providerMessageId: null,
      },
      {
        id: 'r2',
        createdAt: '2026-11-16T10:00:09Z',
        kind: 'publication_notification',
        recipient: 'bounced@example.com',
        subject: 's',
        status: 'failed',
        error: 'SendGrid 400: bounced',
        providerMessageId: null,
      },
    ]);
    renderAt('/admin?module=communication&tab=history');

    const row = await screen.findByRole('button', {
      name: 'Open details: New article: A bonus is not yours until it is paid',
    });
    expect(screen.getByText('Automated')).toBeDefined();
    expect(screen.getByText('3 recipients')).toBeDefined();
    expect(screen.getByText('2 delivered · 1 not delivered')).toBeDefined();

    fireEvent.click(row);
    expect(await screen.findByText('bounced@example.com')).toBeDefined();
    expect(api.getDeliveries).toHaveBeenCalledWith('publication:pub-1');
    expect(screen.getByText('Email type')).toBeDefined();
    const cells = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(cells.indexOf('bounced@example.com')).toBeLessThan(cells.indexOf('ok@example.com'));
    expect(screen.getByText('Failed — SendGrid 400: bounced')).toBeDefined();
  });

  it('asks the server for one email type named in the address', async () => {
    renderAt('/admin?module=communication&tab=history&source=kind%3Aclient_birthday');
    await waitFor(() =>
      expect(api.getHistoryPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ origin: 'kind:client_birthday' }),
      ),
    );
  });

  it('says when automated emails could not be loaded', async () => {
    api.getHistoryPage.mockResolvedValue({
      entries: logs,
      total: 1,
      senderOptions: [],
      kindOptions: [],
      deliveryLogUnavailable: true,
    });
    renderAt('/admin?module=communication&tab=history');
    expect(
      await screen.findByText(
        'Automated emails could not be loaded; showing campaigns and individual messages only.',
      ),
    ).toBeDefined();
  });

  it('says so when the recipients of a send cannot be loaded', async () => {
    api.getHistoryPage.mockResolvedValue({
      entries: [birthday],
      total: 1,
      senderOptions: [],
      kindOptions: [],
    });
    api.getDeliveries.mockRejectedValue(new Error('500'));
    renderAt('/admin?module=communication&tab=history');
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Open details: New article: A bonus is not yours until it is paid',
      }),
    );
    expect(await screen.findByText('Could not load the recipients of this send.')).toBeDefined();
  });
});
