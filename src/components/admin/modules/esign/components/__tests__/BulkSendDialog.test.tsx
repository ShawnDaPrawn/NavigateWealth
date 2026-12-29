import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { toast } from 'sonner';
import { BulkSendDialog } from '../BulkSendDialog';

const api = vi.hoisted(() => ({
  listTemplates: vi.fn(),
  createCampaign: vi.fn(),
  materialiseTemplateDraft: vi.fn(),
  uploadDocument: vi.fn(),
  saveDraftSigners: vi.fn(),
  sendInvites: vi.fn(),
  recordCampaignRowResult: vi.fn(),
}));
vi.mock('../../api', () => ({ esignApi: api }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('../../../communication', () => ({
  communicationApi: {
    getGroups: async () => [
      {
        id: 'renewals',
        name: 'Renewals',
        clientCount: 3,
        clientIds: ['cedar', 'missing', 'deleted'],
        externalContacts: [{ name: ' Maple ', email: ' maple@example.invalid ' }],
      },
    ],
    getClients: async () => [
      { id: 'cedar', firstName: 'Cedar', surname: 'Example', email: ' cedar@example.invalid ' },
      { id: 'missing', firstName: 'No address', email: ' ' },
      { id: 'other', firstName: 'Unrelated', email: 'other@example.invalid' },
    ],
  },
}));

const reviewer = { name: 'Review', email: 'review@example.invalid', role: 'Reviewer', order: 2 };
const cedar = { name: 'Cedar Example', email: 'cedar@example.invalid', role: 'Signer', order: 1 };
const maple = { name: 'Maple', email: 'maple@example.invalid', role: 'Signer', order: 1 };
const rows = [
  { rowId: 'group-renewals-1', signers: [cedar, reviewer] },
  { rowId: 'group-renewals-2', signers: [maple, reviewer] },
];
const client = { name: 'Client', email: '', role: 'Signer', order: 1 };
const template = {
  id: 't1',
  name: 'Mandate',
  version: 4,
  recipients: [client, reviewer],
  documents: [],
  fields: [
    { type: 'signature', recipientIndex: 0, documentId: 'original', page: 1, required: true },
  ],
};
const campaign = {
  id: 'c1',
  templateId: 't1',
  templateVersion: 4,
  title: 'Mandate',
  expiryDays: 30,
};
const send = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Send \d+ envelope/ });

// Radix scrolls the active option into view when opening with the keyboard.
beforeAll(() => {
  if (!('scrollIntoView' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: vi.fn(),
      configurable: true,
    });
    return () => {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    };
  }
});
beforeEach(() => {
  vi.resetAllMocks();
  api.sendInvites.mockResolvedValue({ envelopeId: 'sent' });
});

async function choose(trigger: HTMLElement, name: RegExp) {
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}

async function compose(
  recipients: object[] = template.recipients,
  documents: { documentId: string }[] = [],
  fields: object[] = template.fields,
) {
  api.listTemplates.mockResolvedValue({
    templates: [{ ...template, recipients, documents, fields }],
  });
  const onCompleted = vi.fn();
  const onOpenChange = vi.fn();
  render(<BulkSendDialog open onCompleted={onCompleted} onOpenChange={onOpenChange} />);
  await screen.findByText('Choose a predefined client group');
  await choose(screen.getAllByRole('combobox')[0], /Mandate/);
  const pdf = new File(['%PDF-1.7'], 'Mandate.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByRole('dialog').querySelector('input[accept="application/pdf"]')!, {
    target: { files: [pdf] },
  });
  return { onCompleted, onOpenChange, pdf };
}

async function selectGroup() {
  await choose(within(screen.getByRole('tabpanel')).getByRole('combobox'), /Renewals/);
}

describe('BulkSendDialog', () => {
  it('reads a list that Excel saved in the Windows alphabet', async () => {
    await compose();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'CSV Import' }), { button: 0 });
    const list = Uint8Array.from('email,name\na@example.test,Andr\u00e9', (c) => c.charCodeAt(0));
    const field = screen.getByLabelText<HTMLInputElement>('CSV file');
    fireEvent.change(field, {
      target: { files: [new File([list], 'signers.csv', { type: 'text/csv' })] },
    });
    const box = screen.getByPlaceholderText<HTMLTextAreaElement>(/Paste CSV here/);
    await waitFor(() => expect(box.value).toBe('email,name\na@example.test,Andr\u00e9'));
    // A corrected file of the same name can be chosen after it.
    const emptied = vi.spyOn(field, 'value', 'set');
    fireEvent.click(field);
    expect(emptied).toHaveBeenCalledWith('');
  });

  it('says that the templates did not load, and loads them on request', async () => {
    api.listTemplates.mockRejectedValueOnce(new Error('Offline'));
    render(<BulkSendDialog open onCompleted={vi.fn()} onOpenChange={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded');
    api.listTemplates.mockResolvedValue({ templates: [template] });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await choose(screen.getAllByRole('combobox')[0], /Mandate/);
  });

  it('blocks a group when a secondary signer has no default email', async () => {
    await compose([client, { ...reviewer, email: '' }]);
    await selectGroup();
    expect(screen.getByText(/Group send can only fill the first slot/)).toBeTruthy();
    expect(screen.getByText('0 ready envelopes')).toBeTruthy();
    expect(send().disabled).toBe(true);
    expect(api.createCampaign).not.toHaveBeenCalled();
  });

  it('plans only reachable members, preserves the reviewer and continues after an invite fails', async () => {
    const { onCompleted, onOpenChange, pdf } = await compose();
    await selectGroup();
    expect(screen.getByText(/No address has no email address/)).toBeTruthy();
    expect(screen.getByText('2 ready envelopes')).toBeTruthy();
    const results = rows.map((row) => ({ ...row, status: 'queued' }));
    const failed = { ...rows[0], status: 'failed', errorMessage: 'Delivery unavailable' };
    const done = {
      ...campaign,
      status: 'partial',
      sentCount: 1,
      failedCount: 1,
      results: [failed, { ...rows[1], status: 'sent' }],
    };
    api.createCampaign.mockResolvedValue({ campaign: { ...campaign, results } });
    api.uploadDocument
      .mockResolvedValueOnce({ envelope: { id: 'a', document_id: 'pdf-a' } })
      .mockResolvedValueOnce({ envelope: { id: 'b', document_id: 'pdf-b' } });
    api.sendInvites.mockRejectedValueOnce(new Error('Delivery unavailable'));
    api.recordCampaignRowResult
      .mockResolvedValueOnce({ campaign: { ...campaign, results: [failed, results[1]] } })
      .mockResolvedValueOnce({ campaign: done });

    fireEvent.click(send());
    const close = await screen.findByRole('button', { name: 'Done' });
    expect(api.createCampaign).toHaveBeenCalledWith({
      templateId: 't1',
      templateVersion: 4,
      title: 'Mandate',
      expiryDays: 30,
      rows,
    });
    expect(api.uploadDocument).toHaveBeenCalledWith({
      files: [pdf],
      context: expect.objectContaining({ campaignId: 'c1', templateVersion: 4 }),
    });
    expect(api.saveDraftSigners.mock.calls[1]).toMatchObject(['b', rows[1].signers]);
    expect(api.sendInvites).toHaveBeenCalledTimes(2);
    expect(api.sendInvites.mock.calls).toMatchObject([
      [
        'a',
        {
          signers: [cedar, reviewer],
          fields: [{ document_id: 'pdf-a', signerIndex: 0, envelope_id: 'a' }],
        },
      ],
      [
        'b',
        {
          signers: [maple, reviewer],
          fields: [{ document_id: 'pdf-b', signerIndex: 0, envelope_id: 'b' }],
        },
      ],
    ]);
    expect(api.recordCampaignRowResult.mock.calls).toEqual([
      ['c1', rows[0].rowId, { status: 'failed', errorMessage: 'Delivery unavailable' }],
      ['c1', rows[1].rowId, { status: 'sent', envelopeId: 'b' }],
    ]);
    expect(screen.getByText('1 sent · 1 failed · 2 total')).toBeTruthy();
    expect(onCompleted).toHaveBeenCalledWith(done);
    fireEvent.click(close);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('counts a document that nobody was told about as failed, and says why', async () => {
    await compose(template.recipients, [{ documentId: 'original' }]);
    await selectGroup();
    api.createCampaign.mockResolvedValue({
      campaign: { ...campaign, results: [{ ...rows[0], status: 'queued' }] },
    });
    api.materialiseTemplateDraft.mockResolvedValue({ envelope: { id: 'a' }, documentMap: {} });
    api.sendInvites.mockResolvedValue({ envelopeId: 'a', refused: [cedar.name] });
    api.recordCampaignRowResult.mockResolvedValue({
      campaign: { ...campaign, results: [], sentCount: 0, failedCount: 1 },
    });
    fireEvent.click(send());
    await screen.findByRole('button', { name: 'Done' });
    expect(api.recordCampaignRowResult).toHaveBeenCalledExactlyOnceWith('c1', rows[0].rowId, {
      status: 'failed',
      errorMessage: expect.stringContaining('email was refused'),
      envelopeId: 'a',
    });
  });

  it("sends each row with the template's code step, copy-only people and field rules", async () => {
    const rule = { conditional: { rules: [{ sourceFieldId: 'tick' }] } };
    await compose(
      [
        { ...client, otpRequired: true },
        { ...reviewer, kind: 'cc' },
      ],
      [{ documentId: 'original' }],
      [
        { ...template.fields[0], key: 'tick' },
        { ...template.fields[0], key: 'why', metadata: rule },
      ],
    );
    await selectGroup();
    api.createCampaign.mockResolvedValue({
      campaign: { ...campaign, results: [{ ...rows[0], status: 'queued' }] },
    });
    api.materialiseTemplateDraft.mockResolvedValue({ envelope: { id: 'a' }, documentMap: {} });
    api.recordCampaignRowResult.mockResolvedValue({
      campaign: { ...campaign, results: [], sentCount: 1, failedCount: 0 },
    });
    fireEvent.click(send());
    await screen.findByRole('button', { name: 'Done' });

    const people = [
      { email: cedar.email, otpRequired: true },
      { email: reviewer.email, otpRequired: false, kind: 'cc' },
    ];
    // The draft holds the same rules, for a row whose invitation fails.
    expect(api.saveDraftSigners.mock.calls[0][1]).toMatchObject(people);
    const { signers, fields } = api.sendInvites.mock.calls[0][1];
    expect(signers).toMatchObject(people);
    expect(fields[1].metadata.conditional.rules[0].sourceFieldId).toBe(fields[0].id);
  });

  it('keeps the CSV after validation fails and dispatches only queued rows on retry', async () => {
    const { onCompleted } = await compose([client], [{ documentId: 'original' }]);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'CSV Import' }), { button: 0 });
    const csv = () => screen.getByPlaceholderText<HTMLTextAreaElement>(/Paste CSV here/);
    const invalid = 'email,name\ninvalid,Cedar';
    fireEvent.change(csv(), { target: { value: 'email,name' } });
    expect(send().disabled).toBe(true);
    fireEvent.change(csv(), { target: { value: invalid } });
    api.createCampaign.mockRejectedValueOnce(new Error('Invalid email on row 1'));
    fireEvent.click(send());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Invalid email on row 1'));
    expect(csv().value).toBe(invalid);
    expect(api.sendInvites).not.toHaveBeenCalled();
    expect(onCompleted).not.toHaveBeenCalled();

    const fixed = 'email,name\ncedar@example.invalid,Cedar\nmaple@example.invalid,Maple';
    fireEvent.change(csv(), { target: { value: fixed } });
    const results = [
      { rowId: 'cedar', status: 'sent', signers: [cedar] },
      { rowId: 'maple', status: 'queued', signers: [maple] },
    ];
    api.createCampaign.mockResolvedValue({ campaign: { ...campaign, results } });
    api.materialiseTemplateDraft.mockResolvedValue({
      envelope: { id: 'env' },
      documentMap: { original: 'copy' },
    });
    api.recordCampaignRowResult.mockResolvedValue({
      campaign: {
        ...campaign,
        results: results.map((row) => ({ ...row, status: 'sent' })),
        sentCount: 2,
        failedCount: 0,
      },
    });
    fireEvent.click(send());
    await screen.findByRole('button', { name: 'Done' });
    expect(api.createCampaign).toHaveBeenLastCalledWith(
      expect.objectContaining({ csvText: fixed }),
    );
    expect(api.uploadDocument).not.toHaveBeenCalled();
    expect(api.sendInvites).toHaveBeenCalledTimes(1);
    expect(api.sendInvites).toHaveBeenCalledWith(
      'env',
      expect.objectContaining({
        fields: [expect.objectContaining({ signerIndex: 0, document_id: 'copy' })],
      }),
    );
  });
});
