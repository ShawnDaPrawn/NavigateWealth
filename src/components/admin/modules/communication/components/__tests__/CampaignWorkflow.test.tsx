import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { communicationApi } from '../../api';
import type { CommunicationDraft, ClientGroup, EmailTemplate } from '../../types';
import { CustomGroupManager } from '../CustomGroupManager';
import { GroupList } from '../groups/GroupList';
import { RecipientSelector } from '../RecipientSelector';
import { Step1Recipients } from '../steps/Step1Recipients';
import { Step3Review } from '../steps/Step3Review';
import { CommunicationValidation } from '../CommunicationValidation';
import { WhatsAppComposer } from '../WhatsAppComposer';
import { EmailTemplateEditor } from '../EmailTemplateEditor';
import { GlobalFooterEditor } from '../GlobalFooterEditor';

const { client, group } = vi.hoisted(() => ({
  client: {
    id: 'maya',
    firstName: 'Maya',
    surname: 'Nkosi',
    lastName: 'Nkosi',
    email: 'maya@example.test',
    hasEmailOptIn: true,
    hasWhatsAppOptIn: false,
  },
  group: {
    id: 'custom',
    name: 'Investors',
    description: 'Portfolio reviews',
    type: 'custom',
    clientCount: 1,
    clientIds: ['maya'],
  } satisfies ClientGroup,
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('../../api', () => ({
  communicationApi: {
    getClients: vi.fn(async () => [
      client,
      { ...client, id: 'two', firstName: 'Ari', email: 'ari@example.test', hasEmailOptIn: false },
    ]),
    getGroups: vi.fn(async () => [group]),
    updateGroup: vi.fn(),
    deleteGroup: vi.fn(),
    getProviders: async () => [],
    createGroup: vi.fn(),
    createCampaign: vi.fn(async () => ({ id: 'campaign' })),
    sendCampaign: vi.fn(),
    getAllTemplates: async () => [
      { id: 'review', name: 'Portfolio letter', subject: 'Review', bodyHtml: '<p>Review due</p>' },
    ],
    getTemplate: async (): Promise<EmailTemplate> => ({
      id: 'welcome',
      name: 'Welcome',
      enabled: true,
      title: 'Welcome to Navigate',
      subject: 'Welcome',
      subtitle: '',
      greeting: 'Hello',
      fields: ['Name'],
      buttonLabel: '',
      buttonUrl: '',
      footerNote: '',
      bodyHtml: '<p>Welcome</p>',
    }),
    saveTemplate: vi.fn(async (template: EmailTemplate) => template),
    getFooterSettings: async () => ({
      address: 'Office<br />Pretoria',
      companyName: 'Firm',
      copyrightText: '© {{Year}}',
      socialLinks: {},
    }),
    saveFooterSettings: vi.fn(),
  },
}));

const draft: CommunicationDraft = {
  step: 1,
  channel: 'email',
  recipientType: 'single',
  subject: 'Annual review',
  bodyHtml: '<p>Hello</p>',
  selectedRecipients: [],
  attachments: [],
  scheduling: { type: 'immediate' },
};

it('marks opted-out addresses and selects the eligible client', async () => {
  const change = vi.fn();
  render(
    <RecipientSelector
      recipientType="multiple"
      channel="email"
      selectedClients={[]}
      selectedGroup={null}
      onClientsChange={change}
      onGroupChange={vi.fn()}
      onRecipientTypeChange={vi.fn()}
    />,
  );
  expect(await screen.findByText('Email opt-out')).toBeTruthy();
  fireEvent.click(screen.getByText('Maya Nkosi'));
  expect(change).toHaveBeenCalledWith([client]);
});

it('requires a recipient and send permission, then sends the persisted campaign by ID', async () => {
  const update = vi.fn();
  const { rerender } = render(
    <Step1Recipients draft={draft} updateDraft={update} onNext={vi.fn()} />,
  );
  expect(screen.getByRole('button', { name: 'Continue to message' }).hasAttribute('disabled')).toBe(
    true,
  );
  fireEvent.click(await screen.findByText('Maya Nkosi'));
  expect(update).toHaveBeenCalledWith(expect.objectContaining({ selectedRecipients: [client] }));
  const props = {
    draft: { ...draft, step: 3, selectedRecipients: [client] },
    updateDraft: update,
    onBack: vi.fn(),
    onReset: vi.fn(),
  };
  rerender(<Step3Review {...props} canSend={false} />);
  expect(screen.getByRole('button', { name: 'Send now' }).hasAttribute('disabled')).toBe(true);
  rerender(<Step3Review {...props} canSend />);
  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  await waitFor(() => expect(communicationApi.sendCampaign).toHaveBeenCalledWith('campaign'));
  expect(communicationApi.createCampaign).toHaveBeenCalledWith(
    expect.objectContaining({
      subject: 'Annual review',
      selectedRecipients: [expect.objectContaining({ id: 'maya', name: 'Maya Nkosi' })],
    }),
  );
});

it('blocks a send when validation returns no eligible contacts', () => {
  const proceed = vi.fn();
  const props = { onProceed: proceed, onCancel: vi.fn(), channel: 'email' as const };
  const validation = {
    isValid: true,
    errors: [],
    warnings: ['Check exclusions'],
    eligibleRecipients: [],
    ineligibleRecipients: [],
  };
  const { rerender } = render(<CommunicationValidation {...props} validation={validation} />);
  expect(screen.getByRole('button', { name: /Send to 0/ }).hasAttribute('disabled')).toBe(true);
  rerender(
    <CommunicationValidation
      {...props}
      validation={{ ...validation, eligibleRecipients: [client] }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to 1/ }));
  expect(proceed).toHaveBeenCalledOnce();
});

it('normalises external contact addresses and counts them as group members', async () => {
  render(<CustomGroupManager />);
  await screen.findByText('Investors');
  fireEvent.click(screen.getByText('Create New Group'));
  fireEvent.change(screen.getByPlaceholderText(/Gold Tier Clients/), {
    target: { value: 'Annual review' },
  });
  fireEvent.click(screen.getByText('Add Contact'));
  fireEvent.change(screen.getByPlaceholderText('name@example.com'), {
    target: { value: 'ARI@example.test' },
  });
  fireEvent.click(screen.getByText('Save Group'));
  await waitFor(() =>
    expect(communicationApi.createGroup).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Annual review',
        clientCount: 1,
        externalContacts: [expect.objectContaining({ email: 'ari@example.test' })],
      }),
    ),
  );
});

it('passes the complete saved audience to the composer', () => {
  const select = vi.fn();
  render(<GroupList groups={[group]} onEdit={vi.fn()} onDelete={vi.fn()} onSelectGroup={select} />);
  fireEvent.click(screen.getByText('Use This Group'));
  expect(select).toHaveBeenCalledWith(group);
});
const common = {
  selectedFrom: 'office',
  onFromChange: vi.fn(),
  attachments: [],
  onAttachmentsChange: vi.fn(),
  onSend: vi.fn(),
  onTestSend: vi.fn(),
};

it('enforces the WhatsApp message limit at 4096 characters', () => {
  const props = {
    ...common,
    fromNumbers: [{ id: 'office', name: 'Office', number: '0000' }],
    onMessageChange: vi.fn(),
  };
  const { rerender } = render(<WhatsAppComposer {...props} messageText={'a'.repeat(4096)} />);
  expect(screen.getByRole('button', { name: 'Send WhatsApp' }).hasAttribute('disabled')).toBe(
    false,
  );
  rerender(<WhatsAppComposer {...props} messageText={'a'.repeat(4097)} />);
  expect(screen.getByRole('button', { name: 'Send WhatsApp' }).hasAttribute('disabled')).toBe(true);
});

it('saves transactional greeting changes without replacing the message body', async () => {
  render(<EmailTemplateEditor templateId="welcome" onBack={vi.fn()} />);
  fireEvent.change(await screen.findByDisplayValue('Hello'), { target: { value: 'Good day' } });
  const save = screen.getByRole('button', { name: 'Save changes' });
  fireEvent.click(save);
  await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
  expect(communicationApi.saveTemplate).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'welcome', greeting: 'Good day', bodyHtml: '<p>Welcome</p>' }),
  );
});

it('round-trips stored footer breaks through a multiline address field', async () => {
  render(<GlobalFooterEditor onBack={vi.fn()} />);
  const address = await screen.findByPlaceholderText(/Enter physical address/);
  expect((address as HTMLTextAreaElement).value).toBe('Office\nPretoria');
  fireEvent.change(address, { target: { value: 'Branch\nDurban' } });
  const save = screen.getByRole('button', { name: 'Save changes' });
  fireEvent.click(save);
  await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
  expect(communicationApi.saveFooterSettings).toHaveBeenCalledWith(
    expect.objectContaining({ address: 'Branch<br />Durban' }),
  );
});

beforeAll(() => {
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  return () => {
    Element.prototype.scrollIntoView = original;
  };
});
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const enter = (placeholder: RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
async function choose(index: number, name: string | RegExp) {
  fireEvent.keyDown(screen.getAllByRole('combobox')[index], { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}
const row = (name: string) => within(screen.getByText(name).closest('tr')!);
const subscriber = { email: 'lee@example.test', source: 'newsletter', subscribedAt: '2026-01-01' };
const newsletter: ClientGroup = {
  ...group,
  id: 'sys_newsletter_contacts',
  type: 'system',
  name: 'Subscribers',
  clientIds: [],
  externalContacts: [subscriber],
};
const dynamic: ClientGroup = {
  ...group,
  id: 'automatic',
  name: 'Teachers',
  clientCount: 8,
  description: 'By profession',
  filterConfig: {
    countryFilters: ['ZA'],
    ageFilters: [{ min: 21 }],
    occupationFilters: ['Teacher'],
    incomeFilters: [{ min: 5000 }],
  },
};

it('sorts, searches and selects an audience while keeping generated groups read-only', async () => {
  const onSelectGroup = vi.fn();
  const provider: ClientGroup = {
    ...group,
    id: 'p1',
    type: 'system',
    autoGenerated: true,
    name: 'Zenith',
  };
  const groups = [dynamic, provider, group, newsletter];
  vi.mocked(communicationApi.getGroups).mockResolvedValueOnce(groups);
  render(<CustomGroupManager onSelectGroup={onSelectGroup} />);
  await screen.findByText('Investors');
  expect(row('Zenith').queryByRole('button', { name: 'Edit group' })).toBeNull();
  expect(row('Zenith').queryByRole('button', { name: 'Delete group' })).toBeNull();
  expect(row('Subscribers').getByText('1 external')).toBeTruthy();
  await choose(1, 'Name (A-Z)');
  expect(screen.getAllByRole('row')[1].textContent).toContain('Investors');
  await choose(1, 'Member Count');
  expect(screen.getAllByRole('row')[1].textContent).toContain('Teachers');
  await choose(0, 'With Filters');
  expect(screen.getAllByRole('row')).toHaveLength(2);
  expect(row('Teachers').getByText('+1 more')).toBeTruthy();
  enter(/Search groups/, 'PORTFOLIO');
  expect(screen.getByText('No Groups Found')).toBeTruthy();
  await choose(0, 'Manual Only');
  fireEvent.click(row('Investors').getByText('Select'));
  expect(onSelectGroup).toHaveBeenCalledWith(group);
});

it('rejects malformed contacts and retries a newsletter edit without replacing membership rules', async () => {
  vi.mocked(communicationApi.getGroups).mockResolvedValueOnce([newsletter]);
  const update = vi.mocked(communicationApi.updateGroup);
  update.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(newsletter);
  render(<CustomGroupManager />);
  await screen.findByText('Subscribers');
  click('Edit group');
  expect(screen.getByDisplayValue<HTMLInputElement>('Subscribers').readOnly).toBe(true);
  enter(/name@example.com/, 'invalid');
  click('Save Group');
  expect(toast.error).toHaveBeenCalledWith(
    'Please fix invalid external contact emails before saving',
  );
  expect(update).not.toHaveBeenCalled();
  enter(/name@example.com/, 'NEW@example.test');
  enter(/Full name/, ' Lee ');
  click('Save Group');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to save group'));
  expect(screen.getByDisplayValue('NEW@example.test')).toBeTruthy();
  click('Save Group');
  await screen.findByText('Investors');
  expect(update).toHaveBeenLastCalledWith(newsletter.id, {
    externalContacts: [{ ...subscriber, name: 'Lee', email: 'new@example.test' }],
  });
});

it('shows the complete filter list for confirmation and preserves the group on a failed deletion', async () => {
  vi.mocked(communicationApi.getGroups).mockResolvedValueOnce([dynamic]);
  const remove = vi.mocked(communicationApi.deleteGroup);
  remove.mockRejectedValueOnce(new Error('Locked')).mockResolvedValueOnce(undefined);
  render(<CustomGroupManager />);
  await screen.findByText('Teachers');
  click('Delete group');
  expect(within(screen.getByRole('alertdialog')).getByText('Occupation')).toBeTruthy();
  click('Cancel');
  expect(remove).not.toHaveBeenCalled();
  click('Delete group');
  click('Delete Group');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to delete group'));
  click('Delete group');
  click('Delete Group');
  await screen.findByText('No Groups');
  expect(remove).toHaveBeenLastCalledWith(dynamic.id);
});

const recipientActions = () => ({
  onRecipientTypeChange: vi.fn(),
  onClientsChange: vi.fn(),
  onGroupChange: vi.fn(),
});

it('recalculates group eligibility on channel changes and omits missing or unrelated clients', async () => {
  const list = { ...group, clientIds: ['maya', 'two', 'gone'] };
  const props = { ...recipientActions(), recipientType: 'group' as const, selectedClients: [] };
  vi.mocked(communicationApi.getClients).mockResolvedValueOnce([
    { ...client, phone: '0800000001' },
    { ...client, id: 'two', firstName: 'Ari', phone: '0800000002', hasWhatsAppOptIn: true },
    { ...client, id: 'three', firstName: 'Jo' },
  ]);
  vi.mocked(communicationApi.getGroups).mockResolvedValueOnce([list]);
  const { rerender } = render(
    <RecipientSelector {...props} selectedGroup={null} channel="email" />,
  );
  await choose(0, /Investors/);
  expect(props.onGroupChange).toHaveBeenCalledWith(list);
  rerender(<RecipientSelector {...props} selectedGroup={list} channel="email" />);
  expect(screen.getByText('2 total')).toBeTruthy();
  expect(screen.queryByText('Jo Nkosi')).toBeNull();
  expect(screen.queryByText('Ineligible')).toBeNull();
  rerender(<RecipientSelector {...props} selectedGroup={list} channel="whatsapp" />);
  expect(screen.getByText('WhatsApp opt-out')).toBeTruthy();
  expect(screen.getByText('Ineligible').parentElement?.textContent).toBe('1Ineligible');
  click('Individual Clients');
  expect(props.onRecipientTypeChange).toHaveBeenCalledWith('multiple');
});

it('filters available recipients by email and clears a manual selection', async () => {
  const props = {
    ...recipientActions(),
    recipientType: 'multiple' as const,
    selectedGroup: null,
    selectedClients: [client],
  };
  render(<RecipientSelector {...props} channel="email" />);
  await screen.findByText('Ari Nkosi');
  enter(/Search by name/, 'MAYA@');
  expect(screen.getByText('No available clients found')).toBeTruthy();
  enter(/Search by name/, 'ARI@');
  expect(screen.getByText('Ari Nkosi')).toBeTruthy();
  click('Clear All');
  expect(props.onClientsChange).toHaveBeenCalledWith([]);
});
