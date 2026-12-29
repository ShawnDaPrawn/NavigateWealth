import { it, describe, expect, vi } from 'vitest';
import { toast } from 'sonner';
import { renderWithQueryClient, render, screen, fireEvent, waitFor } from '@/test/utils';
import { PacketsDialog } from '../PacketsDialog';
import { WebhooksDialog } from '../WebhooksDialog';
import { BrandingDialog } from '../BrandingDialog';
import { RetentionPolicyDialog } from '../RetentionPolicyDialog';
import { NotificationPrefsDialog } from '../NotificationPrefsDialog';
import { RecoveryBinDialog } from '../RecoveryBinDialog';
import { MetricsPanel } from '../MetricsPanel';
import { AuditLogDialog } from '../AuditLogDialog';
import { ReminderConfigPanel, SigningModeSelector } from '../ReminderSettingsPanel';
import { BulkRemindDialog, BulkVoidDialog } from '../BulkActionDialogs';

const esignApi = vi.hoisted(() => ({
  listTemplates: vi.fn(),
  listPackets: vi.fn(),
  listPacketRuns: vi.fn(),
  listWebhookSubscriptions: vi.fn(),
  listWebhookDeliveries: vi.fn(),
  listWebhookDeadLetters: vi.fn(),
  updateWebhookSubscription: vi.fn(),
  getFirmBranding: vi.fn(),
  setFirmBranding: vi.fn(),
  getRetentionPolicy: vi.fn(),
  setRetentionPolicy: vi.fn(),
  getNotificationPreferences: vi.fn(),
  setNotificationPreferences: vi.fn(),
  listRecoveryBin: vi.fn(),
  restoreEnvelope: vi.fn(),
  getMetrics: vi.fn(),
  searchAudit: vi.fn(),
  getReminderConfig: vi.fn(),
  updateSigningMode: vi.fn(),
  bulkRemind: vi.fn(),
  bulkVoid: vi.fn(),
}));
vi.mock('../../api', () => ({ esignApi }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
function inline() {
  return { inline: true, open: true, onOpenChange: vi.fn() };
}
function change(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
const envelope = { id: 'env-1', title: 'Advice agreement' };

describe('e-sign administration', () => {
  it('opens a packet with one required document per ordered step', async () => {
    esignApi.listTemplates.mockResolvedValue({ templates: [{ id: 'a', name: 'Mandate' }] });
    esignApi.listPackets.mockResolvedValue({
      packets: [
        {
          id: 'p',
          name: 'Onboarding',
          steps: [
            { templateId: 'a', templateVersion: 2 },
            { templateId: 'b', templateVersion: 3, label: 'Consent' },
          ],
        },
      ],
    });
    esignApi.listPacketRuns.mockResolvedValue({ runs: [] });
    const { container } = render(<PacketsDialog {...inline()} />);
    await screen.findByText('Onboarding');
    expect(screen.getByText(/1\. Mandate/)).toBeTruthy();
    expect(screen.getByText(/2\. Consent/)).toBeTruthy();
    click('Start');
    expect(container.querySelectorAll('input[type=file]')).toHaveLength(2);
    click('Add recipient');
    expect(screen.getAllByPlaceholderText('email@example.com')).toHaveLength(2);
  });
  it('pauses the selected webhook without displaying its signing secret', async () => {
    const sub = {
      id: 'web1',
      url: 'https://example.test/hook',
      secret: 'private-value',
      active: true,
      events: ['envelope.completed'],
    };
    esignApi.listWebhookSubscriptions
      .mockResolvedValueOnce({ subscriptions: [sub] })
      .mockResolvedValue({ subscriptions: [{ ...sub, active: false }] });
    esignApi.listWebhookDeliveries.mockResolvedValue({ deliveries: [] });
    esignApi.listWebhookDeadLetters.mockResolvedValue({ deliveries: [] });
    render(<WebhooksDialog {...inline()} />);
    await screen.findByText(sub.url);
    expect(screen.queryByText(sub.secret)).toBeNull();
    click('Pause');
    expect(await screen.findByText('paused')).toBeTruthy();
    expect(esignApi.updateWebhookSubscription).toHaveBeenCalledWith('web1', { active: false });
  });
  it('blocks an insecure logo and normalises empty branding fields when saving', async () => {
    esignApi.getFirmBranding.mockResolvedValue({ branding: { display_name: 'Old firm' } });
    esignApi.setFirmBranding.mockResolvedValue({ branding: {} });
    render(<BrandingDialog {...inline()} />);
    change(await screen.findByDisplayValue('Old firm'), '  New firm  ');
    const logo = screen.getByLabelText('Logo URL');
    change(logo, 'http://example.test/logo.png');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    change(logo, '');
    change(screen.getByLabelText('Support email'), 'team@example.test');
    click('Save');
    expect(esignApi.setFirmBranding).toHaveBeenCalledWith({
      display_name: 'New firm',
      support_email: 'team@example.test',
      logo_url: null,
      accent_hex: null,
    });
  });
  it('updates only the draft retention period and preserves the soft-delete policy', async () => {
    const policy = {
      completed_retention_days: 365,
      terminated_retention_days: null,
      draft_retention_days: 30,
      delete_artifacts: false,
    };
    esignApi.getRetentionPolicy.mockResolvedValue({ policy });
    esignApi.setRetentionPolicy.mockResolvedValue({ policy });
    render(<RetentionPolicyDialog {...inline()} />);
    change(await screen.findByDisplayValue('30'), '45');
    click('Save');
    expect(esignApi.setRetentionPolicy).toHaveBeenCalledWith({
      ...policy,
      draft_retention_days: 45,
    });
  });
  it('uses the modal surface for a sender changing to digest notifications', async () => {
    esignApi.getNotificationPreferences.mockResolvedValue({ preferences: { mode: 'every_event' } });
    const onOpenChange = vi.fn();
    render(<NotificationPrefsDialog open onOpenChange={onOpenChange} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(await screen.findByText('Daily digest'));
    click('Save');
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(esignApi.setNotificationPreferences).toHaveBeenCalledWith({ mode: 'digest' });
  });
  it('removes the restored envelope from the recovery bin and refreshes the parent', async () => {
    esignApi.listRecoveryBin.mockResolvedValue({
      envelopes: [{ ...envelope, deleted_at: '2026-01-01' }],
      retention_days: 20,
    });
    const onChanged = vi.fn();
    render(<RecoveryBinDialog {...inline()} onChanged={onChanged} />);
    await screen.findByText(envelope.title);
    click('Restore');
    expect(await screen.findByText('Nothing in the recovery bin.')).toBeTruthy();
    expect(esignApi.restoreEnvelope).toHaveBeenCalledWith(envelope.id);
    expect(onChanged).toHaveBeenCalledOnce();
  });
  it('trims search terms and links audit events to the envelope, not the event id', async () => {
    esignApi.searchAudit.mockResolvedValue({
      total: 1,
      scanned: 28,
      durationMs: 5,
      hits: [
        {
          id: 'event1',
          action: 'signed',
          actor_type: 'signer',
          envelope_title: envelope.title,
          envelope_id: envelope.id,
          at: '2026-01-01',
        },
      ],
    });
    const onOpenEnvelope = vi.fn();
    render(<AuditLogDialog {...inline()} onOpenEnvelope={onOpenEnvelope} />);
    change(screen.getByLabelText('Signer email'), 'alice@example.test');
    change(screen.getByLabelText('Action contains'), ' signed ');
    click('Search');
    await screen.findByText(envelope.title);
    expect(esignApi.searchAudit).toHaveBeenCalledWith(
      expect.objectContaining({ signer_email: 'alice@example.test', action: 'signed' }),
    );
    // In the words of the certificate, not in the codes they are stored under.
    expect(screen.getByText('Document signed')).toBeTruthy();
    expect(screen.getByText('Signer')).toBeTruthy();
    click('Open');
    expect(onOpenEnvelope).toHaveBeenCalledWith(envelope.id);
    click('Reset');
    expect(screen.queryByText(envelope.title)).toBeNull();
  });
  it('searches whole days, from the first minute of the first to the last of the last', async () => {
    vi.stubEnv('TZ', 'Africa/Johannesburg');
    esignApi.searchAudit.mockResolvedValue({ total: 0, scanned: 0, durationMs: 1, hits: [] });
    render(<AuditLogDialog {...inline()} />);
    change(screen.getByLabelText('From'), '2026-12-26');
    change(screen.getByLabelText('To'), '2026-12-27');
    click('Search');
    await waitFor(() =>
      expect(esignApi.searchAudit).toHaveBeenLastCalledWith(
        expect.objectContaining({
          from: '2026-12-25T22:00:00.000Z',
          to: '2026-12-27T21:59:59.999Z',
        }),
      ),
    );
    vi.unstubAllEnvs();
  });
  it('shows signing durations and opens an idle envelope', async () => {
    esignApi.getMetrics.mockResolvedValue({
      statusCounts: {
        total: 2,
        sent: 1,
        completed: 1,
        draft: 0,
        viewed: 0,
        partially_signed: 0,
        declined: 0,
        expired: 0,
        voided: 0,
      },
      funnel: {
        sent: 2,
        opened: 1,
        started: 1,
        completed: 1,
        sentToOpenedPct: 50,
        openedToStartedPct: 100,
        startedToCompletedPct: 100,
      },
      timeToSign: {
        averageMs: 5400000,
        medianMs: 5400000,
        completedCount: 1,
        byTemplate: [
          { templateId: 'tpl-1', name: 'Annual mandate', count: 4, averageMs: 60_000 },
          { templateId: 'tpl-gone', count: 2, averageMs: 60_000 },
          { templateId: null, count: 1, averageMs: 60_000 },
        ],
      },
      stuckEnvelopes: [{ ...envelope, signer_count: 1, days_since_sent: 9 }],
      throughput30d: [{ date: '2026-01-01', completed: 1 }],
    });
    const onOpenEnvelope = vi.fn();
    render(<MetricsPanel onOpenEnvelope={onOpenEnvelope} />);
    await screen.findByText(envelope.title);
    expect(screen.getAllByText('1h 30m')).toHaveLength(2);
    for (const label of ['First signature', 'Annual mandate', 'Unknown template', 'No template'])
      expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText(/tpl-/)).toBeNull();
    click('Open');
    expect(onOpenEnvelope).toHaveBeenCalledWith(envelope.id);
  });
});

describe('envelope actions', () => {
  it('removes reminder editing after the envelope is completed', async () => {
    const envelope = { id: 'e1', status: 'sent' };
    esignApi.getReminderConfig.mockResolvedValue({
      config: { auto_remind: false, escalation_offsets_days: [3, 7] },
    });
    const view = renderWithQueryClient(<ReminderConfigPanel envelope={envelope} />);
    await screen.findByRole('switch', { name: 'Automatic' });
    expect(esignApi.getReminderConfig).toHaveBeenCalledWith('e1');
    view.rerender(<ReminderConfigPanel envelope={{ ...envelope, status: 'completed' }} />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
  describe('the signing order', () => {
    const onModeChange = vi.fn();
    function orderOf(envelopeStatus: string) {
      onModeChange.mockClear();
      esignApi.updateSigningMode.mockReset().mockResolvedValue({ signing_mode: 'parallel' });
      const props = { envelopeId: 'e1', envelopeStatus, onModeChange };
      render(<SigningModeSelector {...props} currentMode="sequential" />);
    }

    it('persists parallel signing of a draft before notifying the parent', async () => {
      orderOf('draft');
      fireEvent.click(screen.getByText('Parallel'));
      await waitFor(() => expect(onModeChange).toHaveBeenCalledWith('parallel'));
      expect(esignApi.updateSigningMode).toHaveBeenCalledWith('e1', 'parallel');
      expect(toast.success).toHaveBeenLastCalledWith('Signing order updated');
    });

    it('asks before it writes to the signers of a sent document', async () => {
      orderOf('sent');
      fireEvent.click(screen.getByText('Parallel'));
      expect(await screen.findByText(/is emailed their invitation now/)).toBeTruthy();
      click('Keep the order');
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(esignApi.updateSigningMode).not.toHaveBeenCalled();
      const pressed = () => screen.getByRole('button', { pressed: true }).textContent;
      expect(pressed()).toMatch(/^Sequential/);

      esignApi.updateSigningMode.mockResolvedValue({ invited: 2, refused: [] });
      fireEvent.click(screen.getByText('Parallel'));
      fireEvent.click(await screen.findByRole('button', { name: 'Invite everyone' }));
      await waitFor(() => expect(onModeChange).toHaveBeenCalledWith('parallel'));
      expect(toast.success).toHaveBeenLastCalledWith('Signing order updated, 2 signers invited');
      expect(pressed()).toMatch(/^Parallel/);
    });

    it('names the signers whose invitation was refused', async () => {
      orderOf('sent');
      esignApi.updateSigningMode.mockResolvedValue({ invited: 1, refused: ['Sipho', 'Lerato'] });
      fireEvent.click(screen.getByText('Parallel'));
      fireEvent.click(await screen.findByRole('button', { name: 'Invite everyone' }));
      await waitFor(() =>
        expect(toast.error).toHaveBeenLastCalledWith(
          expect.stringContaining('no email could be sent to Sipho, Lerato'),
        ),
      );
    });
  });
  it('previews the exact batch before applying a void with the same reason', async () => {
    const props = { open: true, onOpenChange: vi.fn(), onComplete: vi.fn(), envelopeIds: ['e1'] };
    esignApi.bulkVoid.mockResolvedValue({
      voidedCount: 1,
      results: [{ envelopeId: 'e1', title: envelope.title, success: true }],
    });
    render(<BulkVoidDialog {...props} />);
    expect(screen.getByRole('button', { name: 'Preview' }).hasAttribute('disabled')).toBe(true);
    change(screen.getByLabelText('Reason for voiding'), 'New agreement');
    click('Preview');
    const confirm = await screen.findByRole('button', { name: 'Void 1 Envelopes' });
    expect(esignApi.bulkVoid.mock.calls).toEqual([[['e1'], 'New agreement', true]]);
    fireEvent.click(confirm);
    await waitFor(() => expect(props.onComplete).toHaveBeenCalledOnce());
    expect(esignApi.bulkVoid).toHaveBeenLastCalledWith(['e1'], 'New agreement', false);
  });
  it('blocks a bulk reminder when the preview contains no pending signers', async () => {
    esignApi.bulkRemind.mockResolvedValue({
      totalPendingSigners: 0,
      results: [{ envelopeId: 'e2', title: envelope.title, pendingSigners: [] }],
    });
    render(
      <BulkRemindDialog open onOpenChange={vi.fn()} onComplete={vi.fn()} envelopeIds={['e2']} />,
    );
    click('Preview');
    expect(
      (await screen.findByRole('button', { name: 'Send 0 Reminders' })).hasAttribute('disabled'),
    ).toBe(true);
    expect(esignApi.bulkRemind.mock.calls).toEqual([[['e2'], true]]);
  });
});
