import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { answersUntil } from '@/shared/client-application/__tests__/completeAnswers';
import { MemoryRouter, Routes, Route } from 'react-router';
import { GetStartedPage } from '../GetStartedPage';
import { AccountTypeSelectionPage } from '../AccountTypeSelectionPage';
import { ApplicationPage } from '../ApplicationPage';
import { PendingDashboardPage } from '../PendingDashboardPage';
import { DeclinedApplicationPage } from '../DeclinedApplicationPage';

const { auth, post, getApplication, saveApplicationProgress } = vi.hoisted(() => ({
  auth: {
    user: {
      id: 'test1',
      email: 'ari@example.test',
      firstName: 'Ari',
      lastName: 'Kay',
      accountStatus: 'pending',
    },
    updateUser: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  },
  post: vi.fn(),
  getApplication: vi.fn(),
  saveApplicationProgress: vi.fn(async () => ({ success: true })),
}));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/utils/api/client', () => ({ api: { post, getAccessToken: async () => null } }));
vi.mock('@/utils/services/applicationService', () => ({ getApplication, saveApplicationProgress }));

afterEach(() => vi.unstubAllGlobals());

it('prefills the profile but requires a phone number to continue', () => {
  render(
    <MemoryRouter>
      <GetStartedPage />
    </MemoryRouter>,
  );
  expect(screen.getByDisplayValue('ari@example.test')).toBeTruthy();
  const next = screen.getByRole('button', { name: 'Continue to Application' });
  expect(next.hasAttribute('disabled')).toBe(true);
  fireEvent.change(screen.getByPlaceholderText('+1 (555) 123-4567'), {
    target: { value: '0123456789' },
  });
  expect(next.hasAttribute('disabled')).toBe(false);
});

it('synchronizes personal account metadata before opening the application', async () => {
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<AccountTypeSelectionPage />} />
        <Route path="/application/personal-client" element={<p>Application route</p>} />
      </Routes>
    </MemoryRouter>,
  );
  // The steps are named as on the application itself.
  const steps = screen.getAllByRole('listitem').filter((item) => /^\d/.test(item.textContent!));
  expect(steps.map((item) => item.textContent)).toEqual([
    '1Personal',
    '2Contact',
    '3Employment',
    '4Services',
    '5Terms',
  ]);
  fireEvent.click(screen.getByText('Continue as Personal Client'));
  expect(await screen.findByText('Application route')).toBeTruthy();
  const status = { accountStatus: 'application_in_progress', accountType: 'personal' };
  expect(auth.updateUser).toHaveBeenCalledWith(status);
  expect(post).toHaveBeenCalledWith('/profile/update-status', { ...status, userId: 'test1' });
});

it('hides the form on load failure and resumes saved employment details after retry', async () => {
  vi.stubGlobal('scrollTo', vi.fn());
  getApplication
    .mockResolvedValueOnce({ success: false, error: 'Unavailable' })
    .mockResolvedValueOnce({
      success: true,
      data: {
        id: 'draft',
        application_data: {
          ...answersUntil(3),
          currentStep: 3,
          employmentStatus: 'employed',
          employerName: 'Example Employer',
        },
      },
    });
  render(
    <MemoryRouter>
      <ApplicationPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText(/Your saved answers are safe/)).toBeTruthy();
  expect(screen.queryByPlaceholderText('John')).toBeNull();
  expect(saveApplicationProgress).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Try again'));
  expect(await screen.findByDisplayValue('Example Employer')).toBeTruthy();
  expect(getApplication).toHaveBeenCalledTimes(2);
});

it.each([
  [2, 'Step 1 is complete.'],
  [4, 'Steps 1–3 are complete.'],
] as const)('says what is done when a client comes back to step %i', async (step, done) => {
  vi.stubGlobal('scrollTo', vi.fn());
  getApplication.mockResolvedValue({
    success: true,
    data: { id: 'draft', application_data: { ...answersUntil(step), currentStep: step } },
  });
  render(
    <MemoryRouter>
      <ApplicationPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText(done)).toBeTruthy();
});

it.each([
  [PendingDashboardPage, 'Pending Review'],
  [DeclinedApplicationPage, 'Application Not Approved'],
] as const)('lets a client leave the %s page', async (Page, status) => {
  auth.logout.mockClear();
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Page />} />
        <Route path="/login" element={<p>Login route</p>} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText(status)).toBeTruthy();
  fireEvent.click(screen.getByText('Sign Out'));
  expect(await screen.findByText('Login route')).toBeTruthy();
  expect(auth.logout).toHaveBeenCalledOnce();
});
