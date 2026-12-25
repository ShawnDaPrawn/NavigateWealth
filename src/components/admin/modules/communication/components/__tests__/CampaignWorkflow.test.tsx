import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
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
vi.mock('../../api', () => ({
  communicationApi: {
    getClients: async () => [
      client,
      { ...client, id: 'two', firstName: 'Ari', email: 'ari@example.test', hasEmailOptIn: false },
    ],
    getGroups: async () => [group],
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
