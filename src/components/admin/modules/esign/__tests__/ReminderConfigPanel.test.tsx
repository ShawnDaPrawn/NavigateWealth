/**
 * The envelope's reminder settings (Overview tab, and the client profile's
 * envelope dialog).
 *
 * The panel saved on every keystroke: each digit sent a request, showed a
 * toast and disabled the box mid-typing, and an emptied box snapped back to
 * its default. It also carried a second "Send Reminder Now" beside the page's
 * own "Send reminder". The owner reported it on 2026-12-17.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderWithQueryClient, screen, fireEvent, waitFor } from '@/test/utils';
import type { ReminderConfig } from '../types';
import {
  describeReminders,
  parseReminderDays,
  readReminderDraft,
  reminderDraft,
} from '../utils/reminderSchedule';

const api = vi.hoisted(() => ({
  getReminderConfig: vi.fn(),
  updateReminderConfig: vi.fn(),
}));
vi.mock('../api', () => ({ esignApi: api }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ReminderConfigPanel } from '../components/ReminderSettingsPanel';

const DEFAULTS: ReminderConfig = {
  auto_remind: true,
  schedule: 'escalating',
  remind_interval_days: 3,
  max_reminders: 5,
  remind_before_expiry_days: 2,
  escalation_offsets_days: [3, 7, 10, 13],
};

const envelope = (status = 'sent') => ({
  id: 'env-1',
  status,
  expires_at: '2027-01-10T10:00:00.000Z',
});

function renderPanel(status = 'sent', config: ReminderConfig = DEFAULTS) {
  api.getReminderConfig.mockResolvedValue({ config });
  api.updateReminderConfig.mockImplementation(async (_id: string, updates: object) => ({
    config: { ...config, ...updates },
  }));
  return renderWithQueryClient(<ReminderConfigPanel envelope={envelope(status)} frame="divider" />);
}

beforeEach(() => vi.clearAllMocks());

describe('reminder schedule rules', () => {
  it('reads the days however they are typed, and refuses anything but whole days', () => {
    expect(parseReminderDays('3, 7,10  13')).toEqual([3, 7, 10, 13]);
    expect(parseReminderDays('10, 3, 3')).toEqual([3, 10]);
    expect(parseReminderDays('')).toBeNull();
    expect(parseReminderDays('3, 0')).toBeNull();
    expect(parseReminderDays('3, 1.5')).toBeNull();
    expect(parseReminderDays('soon')).toBeNull();
  });

  it('sends what is on screen; turning reminders off leaves the schedule alone', () => {
    const draft = reminderDraft(DEFAULTS);
    expect(readReminderDraft({ ...draft, autoRemind: false })).toEqual({
      updates: { auto_remind: false },
    });
    expect(readReminderDraft({ ...draft, lastChance: false })).toEqual({
      updates: {
        auto_remind: true,
        schedule: 'escalating',
        escalation_offsets_days: [3, 7, 10, 13],
        max_reminders: 5,
        remind_before_expiry_days: 0,
      },
    });
    expect(readReminderDraft({ ...draft, maxReminders: undefined, days: 'x' })).toEqual({
      errors: { days: 'Enter whole days, such as 3, 7, 10', maxReminders: 'Enter at least 1' },
    });
  });

  it('says what will happen, in one sentence', () => {
    expect(describeReminders(DEFAULTS, '2027-01-10T10:00:00.000Z')).toBe(
      'Signers who have not signed get a reminder 3, 7, 10 and 13 days after their invitation, ' +
        'and a last one on 08 Jan 2027, 2 days before the envelope expires. ' +
        'No more than 5 reminders each, counting any you send yourself.',
    );
    expect(
      describeReminders({ ...DEFAULTS, schedule: 'fixed', remind_before_expiry_days: 0 }, null),
    ).toBe(
      'Signers who have not signed get a reminder every 3 days after their invitation. ' +
        'No more than 5 reminders each, counting any you send yourself.',
    );
    expect(describeReminders({ ...DEFAULTS, auto_remind: false })).toMatch(/off/);
  });
});

describe('ReminderConfigPanel', () => {
  it('shows the schedule in words, with no second send button', async () => {
    renderPanel();
    expect(await screen.findByText(/3, 7, 10 and 13 days after their invitation/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /send reminder/i })).toBeNull();
    // Nothing to save until something changes.
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('keeps typing on screen and saves once, on Save', async () => {
    renderPanel();
    const most = await screen.findByLabelText('No more than');
    fireEvent.change(most, { target: { value: '' } });
    fireEvent.change(most, { target: { value: '8' } });
    expect((most as HTMLInputElement).disabled).toBe(false);
    expect(api.updateReminderConfig).not.toHaveBeenCalled();
    // The sentence follows the edit before it is saved.
    expect(screen.getByText(/No more than 8 reminders each/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateReminderConfig).toHaveBeenCalledTimes(1));
    expect(api.updateReminderConfig).toHaveBeenCalledWith('env-1', {
      auto_remind: true,
      schedule: 'escalating',
      escalation_offsets_days: [3, 7, 10, 13],
      max_reminders: 8,
      remind_before_expiry_days: 2,
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
  });

  // Codex review on the first version: the boxes stayed open while a save was
  // in flight, and the saved settings then replaced whatever was typed after
  // Save, under a "Reminders saved" toast.
  it('holds every control still while a save is on its way', async () => {
    renderPanel();
    let finish: (value: { config: ReminderConfig }) => void = () => {};
    api.updateReminderConfig.mockImplementation(
      () => new Promise<{ config: ReminderConfig }>((resolve) => (finish = resolve)),
    );
    const most = await screen.findByLabelText('No more than');
    fireEvent.change(most, { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Saving' });

    const controls = [
      most,
      screen.getByLabelText('Days after the invitation'),
      screen.getByRole('button', { name: 'Fixed interval' }),
      screen.getByRole('checkbox', { name: 'Send a last reminder before the envelope expires' }),
      screen.getByRole('switch'),
    ];
    for (const control of controls) expect(control.matches(':disabled')).toBe(true);

    finish({ config: { ...DEFAULTS, max_reminders: 8 } });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Saving' })).toBeNull());
    const after = screen.getByLabelText('No more than') as HTMLInputElement;
    expect(after.value).toBe('8');
    expect(after.matches(':disabled')).toBe(false);
  });

  it('does not save an empty box, and says why next to it', async () => {
    renderPanel();
    const most = await screen.findByLabelText('No more than');
    fireEvent.change(most, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter at least 1')).toBeTruthy();
    expect(most.getAttribute('aria-invalid')).toBe('true');
    expect(api.updateReminderConfig).not.toHaveBeenCalled();
  });

  it('puts every edit back on Discard', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Fixed interval' }));
    expect(screen.getByLabelText('Every')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByLabelText('Days after the invitation')).toBeTruthy();
    expect((screen.getByLabelText('Days after the invitation') as HTMLInputElement).value).toBe(
      '3, 7, 10, 13',
    );
    expect(api.updateReminderConfig).not.toHaveBeenCalled();
  });

  it('can turn the last reminder off, which the old boxes could not', async () => {
    renderPanel();
    fireEvent.click(
      await screen.findByRole('checkbox', {
        name: 'Send a last reminder before the envelope expires',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.updateReminderConfig).toHaveBeenCalledWith(
        'env-1',
        expect.objectContaining({ remind_before_expiry_days: 0 }),
      ),
    );
  });

  it('only describes the settings once the envelope is no longer waiting for signatures', async () => {
    renderPanel('expired');
    expect(await screen.findByText(/after their invitation/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByLabelText('No more than')).toBeNull();
  });
});
