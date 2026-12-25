import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CommunicationPage } from '../CommunicationPage';
import { CommunicationPreferencesPage } from '../CommunicationPreferencesPage';
import { CategoryLegend } from '../components/CategoryLegend';

const { save, mark } = vi.hoisted(() => ({ save: vi.fn(), mark: vi.fn() }));
vi.mock('../components/PushDeviceCard', () => ({ PushDeviceCard: () => null }));
vi.mock('@/components/modals/ConsultationModal', () => ({ ConsultationModal: () => null }));
vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { email: 'ari@example.test' } }),
}));
vi.mock('../hooks/useCommunicationPreferences', () => ({
  useCommunicationPreferences: () => ({}),
  useUpdatePreferences: () => ({ mutateAsync: save }),
}));
vi.mock('../hooks/useCommunications', () => ({
  useMarkAsRead: () => ({ mutate: mark }),
  useCommunications: () => ({
    data: [
      {
        id: '1',
        from: 'Taylor',
        fromRole: 'Adviser',
        subject: 'Policy review',
        message: '<p>Check <strong>renewal</strong></p>',
        category: 'Policy Update',
        priority: 'normal',
        read: false,
        timestamp: new Date(),
      },
      {
        id: '2',
        from: 'Alex',
        fromRole: 'Adviser',
        subject: 'Your appointment',
        message: 'Meeting reminder',
        category: 'Appointment',
        priority: 'normal',
        read: true,
        timestamp: new Date(),
      },
    ],
  }),
}));

it('filters messages, opens formatted details and marks the unread message', () => {
  render(<CommunicationPage />);
  expect(screen.getByRole('link', { name: 'Email us' }).getAttribute('href')).toBe(
    'mailto:info@navigatewealth.co',
  );
  const search = screen.getByPlaceholderText('Search communications...');
  fireEvent.change(search, { target: { value: 'POLICY' } });
  expect(screen.queryByText('Your appointment')).toBeNull();
  fireEvent.click(screen.getByText('Policy review'));
  expect(mark).toHaveBeenCalledWith('1');
  expect(screen.getByText('renewal').tagName).toBe('STRONG');
});

it('avoids sending another read receipt on opening a read message', () => {
  mark.mockClear();
  render(<CommunicationPage />);
  fireEvent.click(screen.getByText('Your appointment'));
  expect(screen.getByRole('article').textContent).toContain('Meeting reminder');
  expect(mark).not.toHaveBeenCalled();
});

it('distinguishes document requests, analysis results and appointments in the legend', () => {
  render(<CategoryLegend />);
  for (const category of ['Document Required', 'FNA Available', 'Appointment'])
    expect(screen.getByText(category)).toBeTruthy();
});

it('keeps transactional email after disabling optional channels and saves the requested digest', async () => {
  render(<CommunicationPreferencesPage />);
  fireEvent.click(screen.getByText('Enable All'));
  expect(screen.getAllByRole('switch', { checked: true })).toHaveLength(4);
  fireEvent.click(screen.getByText('Disable Optional'));
  expect(screen.getAllByRole('switch', { checked: true })).toHaveLength(1);
  fireEvent.click(screen.getByText('Weekly Summary'));
  fireEvent.click(screen.getByText('Save Preferences'));
  expect(save).toHaveBeenCalledWith({
    transactional: { email: true, sms: false },
    marketing: { email: false, sms: false },
    frequency: 'weekly',
  });
  expect(await screen.findByText(/preferences have been saved successfully/)).toBeTruthy();
});
