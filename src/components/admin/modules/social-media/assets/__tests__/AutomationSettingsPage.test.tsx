/**
 * Automation settings & playbooks is a page of its own: back link, one Save in
 * the header, and the five sections as a segmented control in the address.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router';
import { DataRouter } from '@/test/DataRouter';

const hooks = vi.hoisted(() => {
  const settings = {
    enabled: true,
    posting_timezone: 'Africa/Johannesburg',
    preferred_slots: {},
    channels: ['linkedin', 'instagram', 'x'],
    assets_per_channel: 5,
    posts_per_channel_per_week: 2,
    site_origin: 'https://www.navigatewealth.co',
    style_guide: 'Plain English.',
    compliance_rules: 'No guarantees.',
  };
  const playbooks: unknown[] = [];
  return {
    settings,
    playbooks,
    updateSettings: { mutateAsync: vi.fn(() => Promise.resolve()), isPending: false },
    updatePlaybook: { mutateAsync: vi.fn(() => Promise.resolve()), isPending: false },
  };
});

vi.mock('../../hooks/useSocialAssets', () => ({
  useSocialAutomationSettings: () => ({
    data: hooks.settings,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useSocialPlaybooks: () => ({ data: hooks.playbooks }),
  useUpdateSocialSettings: () => hooks.updateSettings,
  useUpdateSocialPlaybook: () => hooks.updatePlaybook,
}));

import { UnsavedChangesRegistryProvider } from '../../../../../shared/unsaved-changes';
import { AutomationSettingsPage } from '../AutomationSettingsPage';

function Location() {
  return <div data-testid="location">{useLocation().search}</div>;
}

function renderPage(search = '', onBack = vi.fn()) {
  render(
    <UnsavedChangesRegistryProvider>
      <DataRouter initialEntries={[`/admin${search}`]}>
        <AutomationSettingsPage onBack={onBack} />
        <Location />
      </DataRouter>
    </UnsavedChangesRegistryProvider>,
  );
  return onBack;
}

beforeEach(() => vi.clearAllMocks());

describe('AutomationSettingsPage', () => {
  it('is a page with a way back and the five sections as a segmented control', () => {
    const onBack = renderPage();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Automation settings & playbooks' }),
    ).toBeDefined();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'General',
      'Posting slots',
      'Style guide',
      'Compliance',
      'Playbooks',
    ]);
    fireEvent.click(screen.getByRole('button', { name: /weekly pipeline/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('opens the section named in the address', () => {
    renderPage('?section=style');
    expect(screen.getByRole('tab', { name: 'Style guide' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByLabelText('Style guide (read by both routines)')).toBeDefined();
  });

  it('validates before saving and shows the problem inline', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('Site origin (for article links)'), {
      target: { value: 'navigatewealth' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeDefined();
    expect(hooks.updateSettings.mutateAsync).not.toHaveBeenCalled();
  });

  it('saves valid settings', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(hooks.updateSettings.mutateAsync).toHaveBeenCalledTimes(1));
  });

  it('asks before changes are left, but not between its own sections', () => {
    const onBack = renderPage('?section=style');
    const back = () => fireEvent.click(screen.getByRole('button', { name: 'Weekly pipeline' }));
    back();
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByDisplayValue('Plain English.'), {
      target: { value: 'Plain English, short sentences.' },
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Compliance' }), { button: 0 });
    expect(screen.getByTestId('location').textContent).toContain('section=compliance');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    back();
    expect(screen.getByRole('alertdialog').textContent).toContain('are not saved');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed in one playbook when another is saved', async () => {
    const book = (id: string) => ({ id, title: id, instructions: `How to ${id}`, version: 1 });
    hooks.playbooks.splice(0, 2, book('generate'), book('schedule'));
    renderPage('?section=playbooks');
    const text = (id: string) =>
      screen.getByLabelText<HTMLTextAreaElement>(`${id} playbook instructions`);
    const type = (id: string, value: string) => fireEvent.change(text(id), { target: { value } });
    type('generate', 'Generate better');
    type('schedule', 'Schedule better');
    // The server's answer reaches the list before the save is over.
    hooks.updatePlaybook.mutateAsync.mockImplementationOnce(async () => {
      hooks.playbooks[0] = { ...book('generate'), instructions: 'Generate better', version: 2 };
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save generate playbook' }));
    expect(await screen.findByText('v2')).toBeTruthy();
    expect(text('generate').value).toBe('Generate better');
    expect(text('schedule').value).toBe('Schedule better');
    const save = (id: string) =>
      screen.getByRole<HTMLButtonElement>('button', { name: `Save ${id} playbook` }).disabled;
    expect([save('generate'), save('schedule')]).toEqual([true, false]);
    hooks.playbooks.length = 0;
  });
});
