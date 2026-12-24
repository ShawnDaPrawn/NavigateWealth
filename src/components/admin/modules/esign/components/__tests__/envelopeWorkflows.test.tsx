import { expect, it, vi, describe } from 'vitest';
import { render, renderWithQueryClient, screen, fireEvent, waitFor } from '@/test/utils';
import { TemplateLibrary } from '../TemplateLibrary';
import { TemplatePickerDialog } from '../TemplatePickerDialog';
import { EnvelopesList } from '../EnvelopesList';
import { DocumentEditor } from '../DocumentEditor';
import { PrepareFormEditor } from '../PrepareFormEditor';
import { UploadDocumentDialog } from '../UploadDocumentDialog';
import { EmptyState } from '../EmptyState';
import { ProgressIndicator } from '../ProgressIndicator';
import { EnvelopeThumbnail } from '../EnvelopeThumbnail';
import { EmailPreview } from '../EmailPreview';
import type { EsignEnvelope, EsignField, EsignSigner } from '../../types';
import type { Client } from '../../../client-management';

const esignApi = vi.hoisted(() => ({
  listTemplates: vi.fn(),
  updateTemplate: vi.fn(),
  useTemplate: vi.fn().mockResolvedValue({}),
  getAllEnvelopes: vi.fn(),
  uploadDocument: vi.fn(),
  fetchDocumentBlob: vi.fn(),
}));
vi.mock('../../api', () => ({ esignApi }));
vi.mock('@/utils/api/client', () => ({ api: { put: vi.fn() } }));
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
const signature: EsignField = {
  ...timestamps,
  id: 'f1',
  envelope_id: envelope.id,
  signer_id: client.email,
  type: 'signature',
  page: 1,
  x: 5,
  y: 5,
  width: 70,
  height: 40,
  metadata: {},
  required: true,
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
  otp_required: true,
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

describe('prepare and track a signature request', () => {
  it('starts from an empty list, rejects non-PDF files and creates a named client envelope', async () => {
    const onUpload = vi.fn(),
      onSuccess = vi.fn();
    const view = render(<EmptyState onUpload={onUpload} />);
    click('New envelope');
    expect(onUpload).toHaveBeenCalledOnce();
    esignApi.uploadDocument.mockResolvedValue({ envelope });
    view.rerender(
      <UploadDocumentDialog open client={client} onOpenChange={vi.fn()} onSuccess={onSuccess} />,
    );
    const input = screen.getByLabelText(/Document File/);
    fireEvent.change(input, {
      target: { files: [new File(['text'], 'note.txt', { type: 'text/plain' })] },
    });
    expect(screen.getByText('Only PDF files are supported')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload & Continue' }).hasAttribute('disabled')).toBe(
      true,
    );
    const file = new File(['%PDF-1.7'], 'Review advice.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByDisplayValue('Review advice')).toBeTruthy();
    change(screen.getByLabelText(/Message to Signer/), '  Please review  ');
    click('Upload & Continue');
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(envelope.id));
    expect(esignApi.uploadDocument).toHaveBeenCalledWith({
      files: [file],
      context: {
        clientId: client.id,
        title: 'Review advice',
        message: 'Please review',
        expiryDays: 30,
      },
    });
  });
  it('adds the client once with OTP enabled and saves recipients without sending an incomplete request', async () => {
    const onSave = vi.fn();
    render(<DocumentEditor envelope={envelope} client={client} onSave={onSave} />);
    click('Add Leslie Example as Signer');
    expect(screen.queryByRole('button', { name: 'Add Leslie Example as Signer' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Send for Signature' }).hasAttribute('disabled'),
    ).toBe(true);
    click('Save');
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        signers: [expect.objectContaining({ ...recipient, role: 'Client', order: 1 })],
        fields: [],
      }),
    );
  });
  it('requires a signature for every assigned signer before sending', () => {
    const onSendForSignature = vi.fn();
    const witness = { name: 'Witness', email: 'witness@example.test', otpRequired: false };
    const view = render(
      <PrepareFormEditor
        envelope={{ ...envelope, fields: [signature] }}
        signers={[recipient, witness]}
        onSendForSignature={onSendForSignature}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Send for Signature' }).hasAttribute('disabled'),
    ).toBe(true);
    view.unmount();
    render(
      <PrepareFormEditor
        envelope={{
          ...envelope,
          fields: [signature, { ...signature, id: 'f2', signer_id: witness.email }],
        }}
        signers={[recipient, witness]}
        onSendForSignature={onSendForSignature}
      />,
    );
    click('Send for Signature');
    expect(onSendForSignature).toHaveBeenCalledOnce();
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
  it('keeps the signed fraction separate from pending and viewed recipients', () => {
    const signers = [
      signer,
      { ...signer, id: 's2', status: 'pending' as const },
      { ...signer, id: 's3', status: 'viewed' as const },
    ];
    render(<ProgressIndicator envelope={{ ...envelope, signers, status: 'partially_signed' }} />);
    expect(screen.getByText('33%')).toBeTruthy();
    expect(screen.getAllByText('1 of 3 signed').length).toBeGreaterThan(0);
    expect(screen.getByText(/2 pending/)).toBeTruthy();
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
