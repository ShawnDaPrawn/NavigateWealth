import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AIAdvisorPage } from '../AIAdvisorPage';
import { MyAdviserPage } from '../MyAdviserPage';
import { SecuritySettingsPage } from '../SecuritySettingsPage';

const { user, get } = vi.hoisted(() => ({
  user: { id: 'a1', adviserAssigned: true, email: 'ari@example.test' },
  get: vi.fn(),
}));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('@/utils/api', () => ({ api: { get } }));
vi.mock('@/utils/supabase/client', () => ({
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}));
vi.mock('@/components/client/communication/components/PushDeviceCard', () => ({
  PushDeviceCard: () => null,
}));
vi.mock('@/hooks/useSecuritySettings', () => ({
  useSecuritySettings: () => ({
    activityLogs: [],
    securitySettings: { twoFactorEnabled: false, passwordLastChanged: null },
    passwordData: {
      currentPassword: 'original',
      newPassword: 'Kh1mba!Zwelithu#7',
      confirmPassword: 'Mismatch',
    },
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  user.adviserAssigned = true;
});

it('requires a nonblank message before composing email', () => {
  render(
    <MemoryRouter>
      <MyAdviserPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('Message your adviser'));
  const submit = screen.getByRole('button', { name: 'Open in Email' });
  const input = screen.getByPlaceholderText('Type your message here...');
  fireEvent.change(input, { target: { value: '  ' } });
  expect(submit.hasAttribute('disabled')).toBe(true);
  fireEvent.change(input, { target: { value: 'Review please' } });
  expect(submit.hasAttribute('disabled')).toBe(false);
});

it('limits meeting preferences to three slots, lets the client replace a choice and requires a purpose', () => {
  render(
    <MemoryRouter>
      <MyAdviserPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Schedule a meeting' }));
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Submit Meeting Request' });
  const choices = screen.getAllByText(/ at \d{2}:00$/);
  expect(submit.disabled).toBe(true);
  for (const choice of choices.slice(0, 4)) fireEvent.click(choice);
  expect(screen.getByText('Selected: 3/3 time slots')).toBeTruthy();
  expect(submit.disabled).toBe(true);
  fireEvent.click(choices[1]);
  expect(screen.getByText('Selected: 2/3 time slots')).toBeTruthy();
  fireEvent.click(choices[3]);
  expect(screen.getByText('Selected: 3/3 time slots')).toBeTruthy();
});

it('blocks mismatched password confirmation even for a strong password and controls visibility', () => {
  render(
    <MemoryRouter>
      <SecuritySettingsPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  expect(screen.getByText('Very Strong')).toBeTruthy();
  expect(screen.getByText('Passwords do not match.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Update Password' }).hasAttribute('disabled')).toBe(
    true,
  );
  const password = screen.getByPlaceholderText('Enter new password');
  expect(password.getAttribute('type')).toBe('password');
  fireEvent.click(screen.getByRole('button', { name: 'Show new password' }));
  expect(password.getAttribute('type')).toBe('text');
});

it('restores the latest chat and displays a service warning when the adviser is unavailable', async () => {
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  const session = { id: 's1', title: 'Savings plan', updatedAt: '2026-01-01' };
  get.mockImplementation(async (path: string) => {
    if (path === '/ai-advisor/status') return { configured: false };
    if (path === '/ai-advisor/sessions') return { sessions: [session] };
    return {
      session,
      messages: [{ timestamp: '2026-01-01', role: 'user', content: 'How much should I save?' }],
    };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AIAdvisorPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(await screen.findByText('How much should I save?')).toBeTruthy();
  expect(get).toHaveBeenCalledWith('/ai-advisor/sessions/s1');
  expect(await screen.findByText(/temporarily unavailable/)).toBeTruthy();
  view.unmount();
  client.clear();
});

it('only offers adviser messaging to an assigned client', () => {
  user.adviserAssigned = false;
  render(
    <MemoryRouter>
      <MyAdviserPage />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { name: 'Your adviser is being assigned' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Message your adviser' })).toBeNull();
});
