import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { EnvelopeDetailsDialog } from '../components/EnvelopeDetailsDialog';
import { EnvelopeInspector } from '../components/EnvelopeInspector';
import type { EsignEnvelope, EsignSigner } from '../types';

const api = vi.hoisted(() => ({
  getEnvelope: vi.fn(),
  getAuditTrail: vi.fn(),
  getDocumentUrl: vi.fn(),
  getCertificateUrl: vi.fn(),
  downloadEvidencePack: vi.fn(),
  downloadAuditTrailCsv: vi.fn(),
}));
vi.mock('../api', () => ({ esignApi: api }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../components/ReminderSettingsPanel', () => ({
  ReminderConfigPanel: () => <div>Reminder settings</div>,
  SigningModeSelector: () => <div>Change signing mode</div>,
}));

const now = '2026-06-15T12:00:00';
const base: EsignEnvelope = {
  id: 'envelope-123',
  client_id: 'c',
  title: 'Mandate',
  status: 'sent',
  created_at: now,
  updated_at: now,
};
const signer = (id: string, order: number, status: EsignSigner['status']) =>
  ({ id, order, status, email: id + '@example.test' }) as EsignSigner;
const signers = [
  { ...signer('b', 2, 'viewed'), name: 'Bea', role: 'Witness', requires_otp: true },
  { ...signer('a', 1, 'signed'), name: 'Alex', signed_at: now },
];
const props = {
  open: true,
  onOpenChange: vi.fn(),
  onVoidEnvelope: vi.fn(),
  onSendReminder: vi.fn(),
  onDeleteEnvelope: vi.fn(),
  onDownloadDocument: vi.fn(),
  onResumePrepare: vi.fn(),
};
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const tab = (name: string | RegExp) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const menu = () => fireEvent.keyDown(button('More envelope actions'), { key: 'ArrowDown' });
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(now));
  api.getEnvelope.mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('envelope details dialog', () => {
  it('keeps administration out of the client view and shows signer order and verification', () => {
    const envelope = {
      ...base,
      signers,
      signing_mode: 'sequential',
      expires_at: '2026-06-17T12:00:00',
      message: 'Check address',
    } as const;
    render(<EnvelopeDetailsDialog {...props} envelope={envelope} readOnly />);
    expect(screen.getByText('(2 days)')).toBeTruthy();
    expect(screen.getByText('Check address')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Send Reminder|Void/ })).toBeNull();
    expect(screen.queryByText('Reminder settings')).toBeNull();
    // The server gives these to the practice only: a client's press was refused.
    expect(screen.queryByRole('button', { name: /Preview Document|Certificate/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Activity' })).toBeNull();
    tab(/Signers/);
    expect(screen.getByText('Witness')).toBeTruthy();
    expect(screen.getByText('#2')).toBeTruthy();
    expect(screen.getByText('OTP')).toBeTruthy();
    expect(screen.getByText('15 Jun 2026')).toBeTruthy();
  });

  it.each(['declined', 'voided'] as const)(
    'waits for nobody once a document is %s, and says when only an open one expires',
    (status) => {
      const people = [
        { ...signers[1], status: 'viewed' as const },
        { ...signers[0], status: 'pending' as const },
        { ...signer('c', 3, 'pending'), name: 'Cas', kind: 'cc' as const },
      ];
      const envelope = { ...base, signers: people, expires_at: '2026-06-17T12:00:00' };
      const view = render(<EnvelopeDetailsDialog {...props} envelope={envelope} />);
      expect(screen.getByText('Current')).toBeTruthy();
      expect(screen.getByText('(2 days)')).toBeTruthy();
      expect(screen.getByText('0 of 2 signed')).toBeTruthy();

      view.rerender(<EnvelopeDetailsDialog {...props} envelope={{ ...envelope, status }} />);
      expect(screen.queryByText('Current')).toBeNull();
      expect(screen.queryByText('Expires')).toBeNull();
      expect(screen.getAllByText('Did not sign')).toHaveLength(2);
      tab(/Signers/);
      expect(screen.getAllByText('Did not sign')).toHaveLength(2);
      expect(screen.getByText('Receives a copy')).toBeTruthy();
      expect(screen.queryByText(/Pending|Viewed/)).toBeNull();
    },
  );

  it('stays on its tab when the document in it has news', () => {
    const waiting = [signers[1], { ...signers[0], status: 'pending' as const }];
    const view = render(
      <EnvelopeDetailsDialog {...props} envelope={{ ...base, signers: waiting }} />,
    );
    tab(/Signers/);
    expect(screen.getByText('Pending')).toBeTruthy();
    view.rerender(<EnvelopeDetailsDialog {...props} envelope={{ ...base, signers }} />);
    expect(screen.queryByText('Pending')).toBeNull();
    expect(screen.getByRole('tab', { name: /Signers/, selected: true })).toBeTruthy();
    // Another document starts at the front.
    view.rerender(
      <EnvelopeDetailsDialog {...props} envelope={{ ...base, id: 'other', signers }} />,
    );
    expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeTruthy();
  });

  it('targets the selected envelope for reminders and requires a reason to void it', async () => {
    render(<EnvelopeDetailsDialog {...props} envelope={base} />);
    expect(screen.getByText('No expiry set')).toBeTruthy();
    expect(screen.getByText('Change signing mode')).toBeTruthy();
    click('Send Reminder');
    expect(props.onSendReminder).toHaveBeenCalledWith(base.id);
    click('Void');
    expect(button('Void Envelope').disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Wrong terms' } });
    click('Void Envelope');
    await waitFor(() => expect(props.onOpenChange).toHaveBeenCalledWith(false));
    expect(props.onVoidEnvelope).toHaveBeenCalledWith(base.id, 'Wrong terms');
  });

  it('sends one reminder for several quick presses, and is ready for the next once it went out', async () => {
    const pending = Promise.withResolvers<void>();
    props.onSendReminder.mockReturnValue(pending.promise);
    render(<EnvelopeDetailsDialog {...props} envelope={base} />);
    click('Send Reminder');
    click('Sending');
    expect(button('Sending').disabled).toBe(true);
    expect(props.onSendReminder).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve());
    expect(button('Send Reminder').disabled).toBe(false);
  });

  it('leaves a failed activity request at "Try again" until the user retries', async () => {
    api.getAuditTrail
      .mockRejectedValueOnce(new Error('temporarily offline'))
      .mockResolvedValue({ events: [] });
    render(<EnvelopeDetailsDialog {...props} envelope={base} />);
    await act(async () => {
      tab('Activity');
    });
    expect(api.getAuditTrail).toHaveBeenCalledOnce();
    expect(screen.getByText(/could not be loaded/)).toBeTruthy();
    click('Try again');
    await screen.findByText('No activity recorded');
    expect(api.getAuditTrail).toHaveBeenCalledTimes(2);
    expect(api.getAuditTrail).toHaveBeenLastCalledWith(base.id);
  });

  it('reads the whole activity on demand and shows it newest first', async () => {
    const events = [
      { action: 'envelope_sent', at: '2026-06-10T12:00:00Z' },
      {
        id: 'e',
        action: 'custom_update',
        at: now,
        email: 'a@example.test',
        ip: '192.0.2.1',
        metadata: { signer_name: 'Alex', reason: 'Revision' },
      },
      {},
    ];
    api.getAuditTrail.mockResolvedValue({ events });
    // A list hands over the last few events only. They are not the whole story.
    const audit_events = [events[1]] as unknown as EsignEnvelope['audit_events'];
    render(<EnvelopeDetailsDialog {...props} envelope={{ ...base, audit_events }} />);
    tab(/Signers/);
    expect(screen.getByText('No signers configured')).toBeTruthy();
    expect(api.getAuditTrail).not.toHaveBeenCalled();
    tab('Activity');
    await screen.findByText('Custom update');
    expect(
      screen.getAllByText(/^(Custom update|Envelope sent|Event)$/).map((el) => el.textContent),
    ).toEqual(['Custom update', 'Envelope sent', 'Event']);
    expect(screen.getByText('Reason: Revision')).toBeTruthy();
    expect(screen.getByText('192.0.2.1')).toBeTruthy();
    expect(api.getAuditTrail).toHaveBeenCalledOnce();
  });

  it('shows the activity of the document that is open, also when the one before answers last', async () => {
    const before = Promise.withResolvers<unknown>();
    const event = (reason: string) => ({ events: [{ action: 'recalled', metadata: { reason } }] });
    api.getAuditTrail.mockImplementation(async (id: string) =>
      id === base.id ? before.promise : event('Second'),
    );
    const { rerender } = render(<EnvelopeDetailsDialog {...props} envelope={base} />);
    tab('Activity');
    rerender(<EnvelopeDetailsDialog {...props} envelope={{ ...base, id: 'envelope-456' }} />);
    tab('Activity');
    await screen.findByText('Second');
    await act(async () => before.resolve(event('First')));
    expect(screen.getByText('Second')).toBeTruthy();
    expect(screen.queryByText('First')).toBeNull();
  });

  it('distinguishes unavailable links and pending certificates, then opens valid links safely', async () => {
    const envelope = {
      ...base,
      status: 'completed',
      completed_at: now,
      signing_mode: 'parallel',
      expires_at: '2026-06-12',
    } as const;
    const tab = { close: vi.fn(), location: { replace: vi.fn() } };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const url = 'https://example.test/mandate.pdf';
    const cert = 'https://example.test/certificate.pdf';
    api.getDocumentUrl.mockResolvedValueOnce({}).mockResolvedValue({ url });
    api.getCertificateUrl.mockRejectedValueOnce({ status: 404 }).mockResolvedValue({ url: cert });
    render(<EnvelopeDetailsDialog {...props} envelope={envelope} />);
    // It is signed: the last day to sign it means nothing any more.
    expect(screen.queryByText(/Expire/)).toBeNull();
    click('Download PDF');
    expect(props.onDownloadDocument).toHaveBeenCalledWith(base.id);
    click('Preview Document');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Document URL not available'));
    click('Certificate');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('not been generated')),
    );
    expect(tab.close).toHaveBeenCalledTimes(2);
    expect(tab.location.replace).not.toHaveBeenCalled();
    click('Preview Document');
    click('Certificate');
    await waitFor(() => expect(tab.location.replace.mock.calls).toEqual([[url], [cert]]));
  });
});

describe('copying the ID', () => {
  it('says that it was copied only when it was', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Write permission denied.'));
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }));
    vi.spyOn(window, 'prompt').mockReturnValue(null);
    const refused = () => waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));

    const details = render(<EnvelopeDetailsDialog {...props} envelope={base} />);
    const tick = () => button(/^Copy envelope ID/).querySelector('.lucide-check');
    click(/^Copy envelope ID/);
    await refused();
    expect(toast.success).not.toHaveBeenCalled();
    expect(tick()).toBeNull();

    writeText.mockResolvedValue(undefined);
    click(/^Copy envelope ID/);
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenLastCalledWith(base.id);
    expect(tick()).not.toBeNull();
    details.unmount();

    vi.mocked(toast.error).mockClear();
    writeText.mockRejectedValue(new Error('Write permission denied.'));
    render(<EnvelopeInspector {...props} envelope={base} />);
    click(/Copy envelope ID$/);
    await refused();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });
});

describe('envelope inspector', () => {
  it('surfaces delivery failures and identity checks after an activity refresh and reports CSV errors', async () => {
    const history = [
      'envelope_created',
      'document_uploaded',
      'fields_updated',
      'field_deleted',
      'status_changed',
      'invite_sent',
      'invite_send_failed',
      'otp_sent',
      'otp_resent',
      'otp_verified',
      'signer_status_changed',
      'signed',
      'email_failed',
      'reminder_queued',
    ].map((action) => ({ action }));
    const events = [
      ...history,
      { action: 'document_uploaded', at: '2026-06-03', metadata: { fileCount: 2 } },
      { action: 'invite_sent', at: '2026-06-12', metadata: { signerName: 'Bea' }, ip: 'unknown' },
      { action: 'otp_sent', at: '2026-06-15T10:00:00', metadata: { note: 'Sent by SMS' } },
      { action: 'viewed', at: '2026-06-13T10:00:00' },
      { action: 'signed', at: '2026-06-15T11:55:00', metadata: { signerName: 'Alex' } },
      { action: 'email_failed', metadata: { recipients: ['a@example.test', 'b@example.test'] } },
      { action: 'envelope_expired_auto', metadata: { signedCount: 2, totalSigners: 3 } },
      { action: 'reminder_sent', metadata: { signerName: 'Bea' } },
      { action: 'soft_deleted', metadata: { reason: 'withdrawn' } },
      { action: 'evidence_pack_exported', metadata: { filename: 'signed.pdf' } },
      { action: 'paused', metadata: { signerName: 'Alex' } },
      {
        id: 'f',
        action: 'invite_send_failed',
        at: now,
        ip: '192.0.2.2',
        email: 'b@example.test',
        metadata: { signerName: 'Bea' },
      },
    ];
    api.getAuditTrail.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ events });
    api.downloadAuditTrailCsv.mockRejectedValue(new Error('offline'));
    render(<EnvelopeInspector {...props} envelope={base} />);
    click('Activity');
    await screen.findByText('The activity of this document could not be loaded.');
    click('Overview');
    click('Activity');
    await screen.findByText('Signing invitation to Bea could not be sent');
    expect(screen.getByText('2 documents merged and uploaded')).toBeTruthy();
    expect(screen.getByText('The signer entered the code they were sent')).toBeTruthy();
    expect(screen.getByText('Sent by SMS')).toBeTruthy();
    expect(screen.getByText('Document opened')).toBeTruthy();
    expect(screen.getByText(/emailed to a@example.test, b@example.test\. Please/)).toBeTruthy();
    expect(screen.getByText('Reminder queued')).toBeTruthy();
    expect(screen.getByText('2 of 3 had signed')).toBeTruthy();
    expect(screen.getByText('Reminder sent to Bea')).toBeTruthy();
    expect(screen.getByText('Reason: withdrawn')).toBeTruthy();
    expect(screen.getByText('signed.pdf')).toBeTruthy();
    expect(screen.getByText('For Alex')).toBeTruthy();
    const times = screen.getAllByText(/^(Just now|5m ago|2h ago)$/);
    expect(times.map((t) => t.textContent)).toEqual(['Just now', '5m ago', '2h ago']);
    expect(screen.queryByText('unknown')).toBeNull();
    expect(screen.getByText('192.0.2.2')).toBeTruthy();
    click('Export CSV');
    expect(api.downloadAuditTrailCsv).toHaveBeenCalledWith(base.id);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to export audit trail'));
  });

  it('tells what happened in the words of the certificate, not in stored codes', async () => {
    api.getAuditTrail.mockResolvedValue({
      events: [
        { action: 'document_uploaded', metadata: { filename: 'mandate.pdf', pageCount: 2 } },
        { action: 'fields_updated', metadata: { fieldCount: 1 } },
        { action: 'status_changed', metadata: { from: 'sent', to: 'partially_signed' } },
        { action: 'signer_status_changed', metadata: { from: 'viewed', to: 'signed' } },
        { action: 'signer_token_rotated', metadata: { reason: 'post_submit' } },
        { action: 'envelope_completion_queued', metadata: { queued: true } },
        { action: 'completion_enqueued', metadata: null },
      ],
    });
    render(<EnvelopeInspector {...props} envelope={base} />);
    click('Activity');
    await screen.findByText('Document uploaded');
    for (const words of [
      'mandate.pdf, 2 pages',
      'Signature fields placed',
      '1 field',
      'From “sent” to “partially signed”',
      'From “viewed” to “signed”',
      'Signing link replaced',
      'Once they had signed',
      // Both used to be "Completion started".
      'All signatures received',
      'Completion started',
    ])
      expect(screen.getByText(words)).toBeTruthy();
    expect(screen.queryByText(/partially_signed|post_submit/)).toBeNull();
  });

  it('names the document by its file and its days the way the rest of the app does', async () => {
    const file = { original_filename: 'mandate.pdf', page_count: 2 };
    api.getEnvelope.mockResolvedValue({ ...base, document: file });
    const shown = { ...base, expires_at: '2027-01-14T15:51:00' };
    const { rerender } = render(<EnvelopeInspector {...props} envelope={shown} />);
    // It said "Document.pdf" for every document, and "Jan 14, 3:51 PM".
    await screen.findByText('mandate.pdf · 2 pages');
    expect(screen.getByText('14 Jan 2027, 15:51')).toBeTruthy();
    api.getEnvelope.mockResolvedValue({ ...base, id: 'envelope-456', document: null });
    rerender(<EnvelopeInspector {...props} envelope={{ ...shown, id: 'envelope-456' }} />);
    await waitFor(() => expect(screen.queryByText('mandate.pdf · 2 pages')).toBeNull());
    expect(screen.queryByText(/Document\.pdf/)).toBeNull();
  });

  it('orders recipients and disables both reminder buttons while the request is pending', async () => {
    const pending = Promise.withResolvers<void>();
    props.onSendReminder.mockReturnValue(pending.promise);
    const recipients = [
      ...signers,
      signer('c', 3, 'pending'),
      { ...signer('d', 4, 'declined'), decline_reason: 'Wrong fee' },
    ];
    api.getEnvelope.mockResolvedValue({ ...base, signers: recipients });
    render(<EnvelopeInspector {...props} envelope={base} />);
    fireEvent.click(await screen.findByText('Signers · 4'));
    const addresses = screen
      .getAllByText(/@example.test/)
      .map((el) => el.textContent?.split(' ')[0]);
    expect(addresses).toEqual(['a', 'b', 'c', 'd'].map((id) => id + '@example.test'));
    expect(screen.getByText(/Waiting for their signature/)).toBeTruthy();
    expect(screen.getByText(/Not their turn yet/)).toBeTruthy();
    expect(screen.getByText(/Declined: “Wrong fee”/)).toBeTruthy();
    click('Remind Bea');
    expect(button('Sending').disabled).toBe(true);
    expect(button('Remind Bea').disabled).toBe(true);
    // The button beside one person is not for everybody who still has to sign.
    expect(props.onSendReminder).toHaveBeenCalledWith(base.id, 'b');
    expect(toast.success).not.toHaveBeenCalled();
    await act(async () => pending.resolve());
    click('Send reminder');
    expect(props.onSendReminder).toHaveBeenLastCalledWith(base.id, undefined);
    await waitFor(() => expect(button('Send reminder').disabled).toBe(false));
  });

  it('waits for nobody, reminds nobody and expires no more once a signer has declined', async () => {
    const people = [
      { ...signer('a', 1, 'declined'), name: 'Alex', decline_reason: 'Wrong fee' },
      { ...signer('b', 2, 'pending'), name: 'Bea' },
      { ...signer('c', 3, 'pending'), name: 'Cas', kind: 'cc' as const },
    ];
    const declined = { ...base, status: 'declined', signers: people } as const;
    render(<EnvelopeInspector {...props} envelope={{ ...declined, expires_at: '2026-07-15' }} />);
    expect(screen.queryByText(/expires|Expires/)).toBeNull();
    expect(screen.queryByText('Reminder settings')).toBeNull();
    fireEvent.click(await screen.findByText('Signers · 3'));
    expect(screen.getByText(/Declined: “Wrong fee”/)).toBeTruthy();
    expect(screen.getByText('Did not sign')).toBeTruthy();
    expect(screen.getByText('Receives a copy')).toBeTruthy();
    // Bea will never be asked.
    expect(screen.queryByText(/Not their turn yet|Pending|Waiting for/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Remind/ })).toBeNull();
  });

  it('acts on the document that is open, also when the one before answers last', async () => {
    const before = Promise.withResolvers<unknown>();
    api.getEnvelope.mockImplementation(async (id: string) =>
      id === base.id ? before.promise : null,
    );
    const { rerender } = render(<EnvelopeInspector {...props} envelope={base} />);
    rerender(<EnvelopeInspector {...props} envelope={{ ...base, id: 'envelope-456' }} />);
    expect(screen.getByText('Send reminder')).toBeTruthy();
    await act(async () => before.resolve({ ...base, status: 'completed' }));
    // Otherwise a finished document's buttons stood on one that still waits.
    expect(screen.getByText('Send reminder')).toBeTruthy();
    expect(screen.queryByText('Download')).toBeNull();
  });

  it('uses the refreshed completed state for actions even if the list still shows sent', async () => {
    api.getEnvelope.mockResolvedValue({
      ...base,
      status: 'completed',
      signing_mode: 'parallel',
      document: { original_filename: 'signed.pdf', page_count: 2 },
    });
    api.downloadEvidencePack.mockRejectedValue(new Error('Evidence unavailable'));
    render(<EnvelopeInspector {...props} envelope={base} />);
    await screen.findByText('signed.pdf · 2 pages');
    expect(screen.queryByText('Send reminder')).toBeNull();
    click('Download');
    expect(props.onDownloadDocument).toHaveBeenCalledWith(base.id);
    click(/Signers/);
    expect(screen.getByText(/at the same time/)).toBeTruthy();
    menu();
    fireEvent.click(await screen.findByText(/Download evidence pack/));
    expect(api.downloadEvidencePack).toHaveBeenCalledWith(base.id, base.title);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Evidence unavailable'));
  });

  it('keeps the reason after a failed void and prevents discarding a signed envelope', async () => {
    const envelope = { ...base, signedCount: 1, status: 'partially_signed' } as const;
    props.onVoidEnvelope.mockRejectedValueOnce(new Error('offline'));
    render(<EnvelopeInspector {...props} envelope={envelope} />);
    menu();
    const action = await screen.findByRole('menuitem', { name: 'Void' });
    expect(screen.queryByText('Discard envelope')).toBeNull();
    fireEvent.click(action);
    const reason = await screen.findByRole<HTMLTextAreaElement>('textbox');
    fireEvent.change(reason, { target: { value: 'Replace terms' } });
    await act(async () => {
      click('Void Envelope');
    });
    expect(props.onOpenChange).not.toHaveBeenCalled();
    expect(reason.value).toBe('Replace terms');
    click('Void Envelope');
    await waitFor(() => expect(props.onOpenChange).toHaveBeenCalledWith(false));
    expect(props.onVoidEnvelope).toHaveBeenCalledTimes(2);
    expect(props.onVoidEnvelope).toHaveBeenLastCalledWith(base.id, 'Replace terms');
  });

  it('falls back to the draft on refresh failure and confirms discard before removal', async () => {
    api.getEnvelope.mockRejectedValue(new Error('offline'));
    const draft: EsignEnvelope = {
      ...base,
      status: 'draft',
      created_at: 'invalid',
      message: 'Check',
    };
    const { rerender } = render(<EnvelopeInspector {...props} envelope={draft} />);
    click('Continue editing');
    expect(props.onResumePrepare).toHaveBeenCalledWith(draft);
    rerender(<EnvelopeInspector {...props} envelope={draft} resumingEnvelopeId={draft.id} />);
    expect(button('Loading').disabled).toBe(true);
    click(/Signers/);
    expect(screen.getByText('No signers added yet.')).toBeTruthy();
    menu();
    fireEvent.click(await screen.findByText('Discard draft'));
    const question = (await screen.findByRole('alertdialog')).textContent;
    // The server keeps it for 90 days. The window said it was gone for good.
    expect(question).toContain('It can be restored from the recovery bin');
    expect(question).not.toMatch(/cannot be undone|permanently|by email/);
    expect(props.onDeleteEnvelope).not.toHaveBeenCalled();
    click('Discard Envelope');
    await waitFor(() => expect(props.onDeleteEnvelope).toHaveBeenCalledWith(draft.id));
  });
});
