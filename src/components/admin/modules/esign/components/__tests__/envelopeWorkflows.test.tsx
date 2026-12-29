import { expect, it, vi, describe } from 'vitest';
import { render, renderWithQueryClient, screen, fireEvent, waitFor } from '@/test/utils';
import { TemplateLibrary } from '../TemplateLibrary';
import { TemplatePickerDialog } from '../TemplatePickerDialog';
import { EnvelopesList } from '../EnvelopesList';
import { EmptyState } from '../EmptyState';
import { EnvelopeThumbnail } from '../EnvelopeThumbnail';
import { EmailPreview } from '../EmailPreview';
import type { EsignEnvelope, EsignSigner } from '../../types';
import type { Client } from '../../../client-management';

const esignApi = vi.hoisted(() => ({
  listTemplates: vi.fn(),
  updateTemplate: vi.fn(),
  useTemplate: vi.fn().mockResolvedValue({}),
  getAllEnvelopes: vi.fn(),
  fetchDocumentBlob: vi.fn(),
}));
vi.mock('../../api', () => ({ esignApi }));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));

const client = {
  firstName: 'Leslie',
  lastName: 'Example',
  email: 'leslie@example.test',
  id: 'client-1',
} as Client;
const recipient = { name: 'Leslie Example', email: client.email, otpRequired: true };
const timestamps = { created_at: '2026-02-03', updated_at: '2026-02-04' };
const envelope: EsignEnvelope = {
  ...timestamps,
  id: 'env-4',
  title: 'Review advice',
  client_id: client.id,
  status: 'draft',
};
const signer: EsignSigner = {
  ...timestamps,
  id: 's1',
  envelope_id: envelope.id,
  order: 1,
  name: recipient.name,
  email: recipient.email,
  access_token: '',
  status: 'signed',
  requires_otp: true,
};
const template = {
  id: 'tpl1',
  name: 'Mandate',
  description: 'Investment form',
  signingMode: 'sequential',
  recipients: [],
  fields: [],
  documents: [],
  createdAt: '2026-01-01',
};
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
function change(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

describe('template library and selection', () => {
  it('edits the template and makes the updated record available for use', async () => {
    esignApi.listTemplates.mockResolvedValue({ templates: [template] });
    const revised = { ...template, name: 'New mandate', signingMode: 'parallel' };
    esignApi.updateTemplate.mockResolvedValue({ template: revised });
    const onUseTemplate = vi.fn();
    render(<TemplateLibrary onUseTemplate={onUseTemplate} />);
    await screen.findByText('Mandate');
    click('Edit');
    change(screen.getByLabelText(/Template Name/), ' New mandate ');
    fireEvent.click(screen.getByText('Parallel'));
    click('Save Changes');
    expect(await screen.findByText(revised.name)).toBeTruthy();
    expect(esignApi.updateTemplate).toHaveBeenCalledWith(
      'tpl1',
      expect.objectContaining({ name: 'New mandate', signingMode: 'parallel' }),
    );
    click('Use');
    await waitFor(() => expect(onUseTemplate).toHaveBeenCalledWith(revised));
  });
  it('says so when the description and the standard message were emptied', async () => {
    esignApi.listTemplates.mockResolvedValue({
      templates: [{ ...template, description: 'Old words', defaultMessage: 'Please sign' }],
    });
    esignApi.updateTemplate.mockClear();
    esignApi.updateTemplate.mockResolvedValue({ template });
    render(<TemplateLibrary onUseTemplate={vi.fn()} />);
    await screen.findByText('Mandate');
    click('Edit');
    change(screen.getByLabelText('Description'), ' ');
    change(screen.getByLabelText(/Message/), '');
    click('Save Changes');
    await waitFor(() => expect(esignApi.updateTemplate).toHaveBeenCalled());
    const sent = esignApi.updateTemplate.mock.lastCall?.[1];
    expect(sent).toMatchObject({ description: '', defaultMessage: '' });
  });
  it('matches by description and counts usage only after confirmation', async () => {
    esignApi.useTemplate.mockClear();
    esignApi.listTemplates.mockResolvedValue({
      templates: [template, { ...template, id: 'tpl2', name: 'Consent', description: 'Identity' }],
    });
    const onSelectTemplate = vi.fn(),
      onOpenChange = vi.fn();
    render(
      <TemplatePickerDialog
        open
        onOpenChange={onOpenChange}
        onStartBlank={vi.fn()}
        onSelectTemplate={onSelectTemplate}
      />,
    );
    await screen.findByText('Consent');
    change(screen.getByPlaceholderText('Search templates...'), 'INVESTMENT');
    expect(screen.queryByText('Consent')).toBeNull();
    fireEvent.click(screen.getByText('Mandate'));
    expect(esignApi.useTemplate).not.toHaveBeenCalled();
    click('Use Template');
    expect(esignApi.useTemplate).toHaveBeenCalledWith(template.id);
    expect(onSelectTemplate).toHaveBeenCalledWith(template);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

it('says that the saved templates did not load, and still lets a person start blank', async () => {
  esignApi.listTemplates.mockRejectedValueOnce(new Error('Offline'));
  const onStartBlank = vi.fn();
  render(
    <TemplatePickerDialog
      open
      onOpenChange={vi.fn()}
      onStartBlank={onStartBlank}
      onSelectTemplate={vi.fn()}
    />,
  );
  expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded');
  expect(screen.queryByText('No saved templates yet.')).toBeNull();
  esignApi.listTemplates.mockResolvedValue({ templates: [template] });
  click('Try again');
  await screen.findByText('Mandate');
});

describe('prepare and track a signature request', () => {
  it('starts a new envelope from an empty list', () => {
    const onUpload = vi.fn();
    render(<EmptyState onUpload={onUpload} />);
    click('New envelope');
    expect(onUpload).toHaveBeenCalledOnce();
  });
  it('uses the firm fallback for email previews and addresses the selected signer', () => {
    render(
      <EmailPreview
        envelope={{
          title: envelope.title,
          firm_name: 'Example Advice',
          message: 'Please sign by Friday',
        }}
        signer={recipient}
      />,
    );
    expect(screen.getByText(/Example Advice sent you "Review advice" to sign/)).toBeTruthy();
    expect(screen.getByText('Hi Leslie Example,')).toBeTruthy();
    expect(screen.getByText('Please sign by Friday')).toBeTruthy();
  });
  it('filters by signer email and makes eligible envelope actions available', async () => {
    esignApi.getAllEnvelopes.mockResolvedValue({
      envelopes: [
        {
          ...envelope,
          status: 'sent',
          signers: [{ ...signer, status: 'pending' }],
          totalSigners: 1,
          signedCount: 0,
        },
        { ...envelope, id: 'env-2', title: 'Unrelated draft' },
      ],
    });
    renderWithQueryClient(<EnvelopesList onViewEnvelope={vi.fn()} onCreateNew={vi.fn()} />);
    await screen.findByText('Unrelated draft');
    change(screen.getByPlaceholderText('Search envelopes...'), client.email);
    expect(screen.queryByText('Unrelated draft')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select envelope Review advice' }));
    expect(screen.getByRole('button', { name: 'Send reminders (1)' })).toBeTruthy();
    click('Clear');
    expect(screen.queryByRole('button', { name: 'Send reminders (1)' })).toBeNull();
  });
  it('shares a thumbnail request for the same version and hides an unavailable preview', async () => {
    esignApi.fetchDocumentBlob.mockResolvedValue(null);
    const first = render(
      <>
        <EnvelopeThumbnail envelopeId="missing" version="v1" hideOnError />
        <EnvelopeThumbnail envelopeId="missing" version="v1" hideOnError />
      </>,
    );
    await waitFor(() => expect(first.container.childElementCount).toBe(0));
    expect(esignApi.fetchDocumentBlob).toHaveBeenCalledOnce();
    first.rerender(<EnvelopeThumbnail envelopeId="missing" version="v2" hideOnError />);
    await waitFor(() => expect(esignApi.fetchDocumentBlob).toHaveBeenCalledTimes(2));
  });
});
