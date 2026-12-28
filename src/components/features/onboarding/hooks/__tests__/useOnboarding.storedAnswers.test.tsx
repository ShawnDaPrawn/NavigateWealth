/**
 * The application form with answers that reached the server another way than
 * through the form, and answers typed while an earlier save is still running.
 */
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Step4Services, Step5Terms } from '../..';
import { useOnboarding } from '../useOnboarding';
import { completeAnswers } from '@/shared/client-application/__tests__/completeAnswers';

const server = vi.hoisted(() => ({
  getApplication: vi.fn(),
  saveApplicationProgress: vi.fn(),
  submitApplication: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  user: { id: 'client-1', email: 'alex@example.test' },
  completeApplication: vi.fn(),
}));
vi.mock('@/utils/services/applicationService', () => server);
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/utils/api/client', () => ({ api: { getAccessToken: async () => 'session' } }));

const stored = (application_data: Record<string, unknown>) =>
  server.getApplication.mockResolvedValue({
    success: true,
    data: { id: 'application-1', application_data },
  });

async function openForm() {
  const form = renderHook(() => useOnboarding());
  await waitFor(() => expect(form.result.current.isInitialLoad).toBe(false));
  return form.result;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  vi.stubGlobal('scrollTo', vi.fn());
  server.saveApplicationProgress.mockReset().mockResolvedValue({ success: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('opens for a client whose products were imported as one text', async () => {
  // The import stored the text of one cell where the form keeps a list, and
  // the form broke on it as soon as the client reached the fourth step.
  stored({
    firstName: 'Alex',
    employmentStatus: 'employed',
    existingProducts: 'Life cover (A-1); Medical aid',
  });
  const form = await openForm();
  const { data, updateData } = form.current;
  expect(data.existingProducts).toEqual(['Life cover (A-1)', 'Medical aid']);
  expect(data.accountReasons).toEqual([]);

  const step = { data, updateData, errors: [] };
  render(<Step4Services {...step} />);
  expect(screen.getByLabelText('Life cover (A-1)')).toBeTruthy();
  render(<Step5Terms {...step} />);
  for (const section of screen.getAllByRole('button', { name: /Services & Interests/ })) {
    fireEvent.click(section);
  }
  expect(screen.getByText('Life cover (A-1), Medical aid')).toBeTruthy();
});

it('saves the answers typed while an earlier save is on its way', async () => {
  stored({ firstName: 'Alex', lastName: 'Smith' });
  const form = await openForm();
  const endOfSave: (() => void)[] = [];
  server.saveApplicationProgress.mockImplementation(
    () => new Promise((resolve) => endOfSave.push(() => resolve({ success: true }))),
  );
  const type = (text: string) =>
    act(async () => {
      form.current.updateData('preferredName', text);
    });
  const askForSave = () =>
    act(async () => {
      void form.current.saveNow();
    });

  await type('A');
  await askForSave();
  await type('Al');
  await askForSave();
  // One at a time: the second waits for the first.
  expect(server.saveApplicationProgress).toHaveBeenCalledOnce();

  await act(async () => endOfSave[0]());
  const sent = server.saveApplicationProgress.mock.calls.map(([, data]) => data.preferredName);
  expect(sent).toEqual(['A', 'Al']);
  expect(form.current.saveStatus).toBe('saving');

  await act(async () => endOfSave[1]());
  expect(form.current.saveStatus).toBe('saved');
  expect(server.saveApplicationProgress).toHaveBeenCalledTimes(2);
});

it('can save again after a save that failed while another was asked for', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  stored({ firstName: 'Alex', lastName: 'Smith' });
  const form = await openForm();
  let failSave: () => void = () => undefined;
  server.saveApplicationProgress.mockImplementationOnce(
    () => new Promise((_, reject) => (failSave = () => reject(new Error('offline')))),
  );
  await act(async () => form.current.updateData('preferredName', 'Al'));
  await act(async () => void form.current.saveNow());
  await act(async () => void form.current.saveNow());
  await act(async () => failSave());
  expect(form.current.saveStatus).toBe('error');

  await act(async () => void (await form.current.saveNow()));
  expect(form.current.saveStatus).toBe('saved');
  expect(server.saveApplicationProgress).toHaveBeenCalledTimes(2);
});

it('sends nothing more once the application is submitted', async () => {
  // Leaving the page, and the answer typed last, each asked for one more save.
  // The server refused it, because a submitted application is closed.
  stored({ ...completeAnswers, currentStep: 5, signatureFullName: '' });
  server.submitApplication.mockResolvedValue({ success: true });
  const form = renderHook(() => useOnboarding());
  await waitFor(() => expect(form.result.current.isInitialLoad).toBe(false));
  vi.useFakeTimers();
  try {
    act(() => form.result.current.updateData('signatureFullName', 'John Doe'));
    await act(async () => {
      expect(await form.result.current.submit()).toEqual({ success: true });
    });
    await act(() => vi.advanceTimersByTimeAsync(5000));
    form.unmount();
  } finally {
    vi.useRealTimers();
  }
  expect(server.submitApplication).toHaveBeenCalledOnce();
  expect(server.submitApplication.mock.lastCall?.[0]).toMatchObject({
    applicationData: { signatureFullName: 'John Doe' },
  });
  expect(server.saveApplicationProgress).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
