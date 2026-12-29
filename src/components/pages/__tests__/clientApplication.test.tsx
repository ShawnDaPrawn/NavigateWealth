import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { answersUntil } from '@/shared/client-application/__tests__/completeAnswers';
import { MemoryRouter, Routes, Route } from 'react-router';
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

it('looks every 15 seconds whether an application was decided, however the answers come in', async () => {
  vi.useFakeTimers();
  const asked = vi.fn();
  const page = () => (
    <MemoryRouter>
      <PendingDashboardPage />
    </MemoryRouter>
  );
  // An answer brings new data of the client, and may bring a new function.
  const answered = () =>
    Object.assign(auth, { user: { ...auth.user }, refreshUser: () => asked() });
  answered();
  const { rerender, unmount } = render(page());
  for (let answer = 0; answer < 5; answer++) {
    answered();
    rerender(page());
  }
  expect(asked).toHaveBeenCalledOnce();
  await act(async () => void (await vi.advanceTimersByTimeAsync(45_000)));
  expect(asked).toHaveBeenCalledTimes(4);
  unmount();
  await vi.advanceTimersByTimeAsync(45_000);
  expect(asked).toHaveBeenCalledTimes(4);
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
