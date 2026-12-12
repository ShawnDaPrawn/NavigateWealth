/**
 * The will builder's questionnaire in the client portal: how it opens, how
 * it moves between steps and what it keeps.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/WillBuilderPage.test.tsx
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { simpleWill } from '../../../../shared/wills/__tests__/fixtures';
import {
  emptyWorking,
  workingFromAnswers,
  type WillWorking,
} from '../../../../shared/wills/questionnaire/working';

const savedAnswers = vi.fn();
const saveAnswers = vi.fn();
const getProfile = vi.fn();

vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1', role: 'client' } }),
}));
vi.mock('../../../../utils/api/client', () => ({
  api: { get: (...args: unknown[]) => getProfile(...args) },
}));
vi.mock('../../../../utils/wills/willsApi', async (original) => ({
  ...(await original<typeof import('../../../../utils/wills/willsApi')>()),
  willsApi: {
    savedAnswers: () => savedAnswers(),
    saveAnswers: (working: unknown) => saveAnswers(working),
    list: () => Promise.resolve({ wills: [] }),
  },
}));

import { WillsApiError } from '../../../../utils/wills/willsApi';
import { SAVE_AFTER_MS } from '../useWillQuestionnaire';
import { WillBuilderPage } from '../WillBuilderPage';

const PROFILE = {
  firstName: 'Thandi',
  lastName: 'Mokoena',
  dateOfBirth: '1980-01-01',
  idNumber: '8001015009087',
  residentialAddressLine1: '12 Jacaranda Street',
  residentialCity: 'Pretoria',
  residentialPostalCode: '0181',
  maritalStatus: 'single',
};

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.search}</output>;
}

function open(at = '/dashboard/estate-planning/will') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <WillBuilderPage />
      <Where />
    </MemoryRouter>,
  );
}

/** Opens the page on answers the server kept. */
async function openWith(working: WillWorking, at?: string) {
  savedAnswers.mockResolvedValue({ answers: working, updatedAt: '2026-12-12T08:00:00Z' });
  open(at);
  await screen.findByRole('heading', { level: 2 });
}

const stepHeading = () => screen.getByRole('heading', { level: 2 }).textContent;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const lastSaved = () => saveAnswers.mock.calls.at(-1)?.[0] as WillWorking;

beforeEach(() => {
  savedAnswers.mockResolvedValue({ answers: null, updatedAt: null });
  saveAnswers.mockResolvedValue({ updatedAt: '2026-12-12T08:00:00Z' });
  getProfile.mockResolvedValue({ success: true, data: PROFILE });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  // Leaving the page sends what was not saved yet. Unmount here, before the
  // mocks are cleared, so that save is not counted against the next test.
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('opening the will builder', () => {
  it('says it is not available while it is switched off for clients', async () => {
    savedAnswers.mockRejectedValue(new WillsApiError('Off', 403, 'WILL_BUILDER_OFF'));
    open();
    expect(
      await screen.findByRole('heading', { name: 'The will builder is not available yet' }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to estate planning' }).getAttribute('href')).toBe(
      '/dashboard/estate-planning',
    );
    expect(getProfile).not.toHaveBeenCalled();
  });

  it('offers to try again when it cannot be opened, and opens when it can', async () => {
    savedAnswers.mockRejectedValueOnce(new WillsApiError('Bad gateway', 502, 'REQUEST_FAILED'));
    open();
    await screen.findByRole('heading', { name: 'Your will could not be opened' });
    press('Try again');
    expect(await screen.findByRole('heading', { name: 'About you' })).toBeTruthy();
  });

  it('starts from the profile, says so, and keeps nothing until an answer changes', async () => {
    open();
    await screen.findByRole('heading', { name: 'About you' });
    expect((screen.getByLabelText('Your full name') as HTMLInputElement).value).toBe(
      'Thandi Mokoena',
    );
    expect(screen.getByText(/We filled in what your profile says/)).toBeTruthy();
    expect(getProfile).toHaveBeenCalledWith(
      '/profile/personal-info?key=user_profile%3Auser-1%3Apersonal_info',
    );
    expect(saveAnswers).not.toHaveBeenCalled();
  });

  it('still opens, unanswered, when the profile cannot be read', async () => {
    getProfile.mockRejectedValue(new Error('offline'));
    open();
    await screen.findByRole('heading', { name: 'About you' });
    expect((screen.getByLabelText('Your full name') as HTMLInputElement).value).toBe('');
  });

  it('opens kept answers at the first step with a question open, without reading the profile', async () => {
    await openWith({
      ...workingFromAnswers(simpleWill()),
      coExecutor: { wanted: null, personId: '' },
    });
    expect(stepHeading()).toBe('Your executor');
    expect(screen.queryByText(/We filled in what your profile says/)).toBeNull();
    expect(getProfile).not.toHaveBeenCalled();
  });

  it('opens the step the address names', async () => {
    await openWith(
      workingFromAnswers(simpleWill()),
      '/dashboard/estate-planning/will?step=executor',
    );
    expect(stepHeading()).toBe('Your executor');
  });

  it('ignores a step the address names that this person is not asked', async () => {
    // Nobody under 18: the guardians step does not apply.
    await openWith(
      workingFromAnswers(simpleWill()),
      '/dashboard/estate-planning/will?step=guardians',
    );
    // Every question is answered and the review has no screen yet, so it
    // opens at the start.
    expect(stepHeading()).toBe('About you');
  });
});

describe('moving between steps', () => {
  it('stays on a step with a question open, and says which', async () => {
    open();
    await screen.findByRole('heading', { name: 'About you' });
    expect(screen.queryByRole('alert')).toBeNull();

    press('Continue');
    expect(stepHeading()).toBe('About you');
    expect(screen.getByText('Say whether South Africa is your permanent home.')).toBeTruthy();
    expect(screen.getByText('One question on this step is still open.')).toBeTruthy();
  });

  it('goes on once the step is answered, and puts the step in the address', async () => {
    open();
    await screen.findByRole('heading', { name: 'About you' });
    fireEvent.click(screen.getByLabelText(/Yes, South Africa is my permanent home/));
    // Answering the last question does not move the person on by itself.
    expect(stepHeading()).toBe('About you');
    press('Continue');
    expect(stepHeading()).toBe('Your executor');
    expect(screen.getByTestId('where').textContent).toBe('?step=executor');

    press('Back');
    expect(stepHeading()).toBe('About you');
  });

  it('lists the steps, marks where the person is, and goes to the one pressed', async () => {
    await openWith(workingFromAnswers(simpleWill()), '/dashboard/estate-planning/will?step=you');
    const steps = within(screen.getAllByRole('navigation', { name: 'Steps of your will' })[0]);
    expect(steps.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '1YouYou are here',
      'ExecutorAnswered',
    ]);
    fireEvent.click(steps.getByRole('button', { name: /Executor/ }));
    expect(stepHeading()).toBe('Your executor');
  });

  it('opens the same list behind "All steps" for a phone', async () => {
    await openWith(workingFromAnswers(simpleWill()), '/dashboard/estate-planning/will?step=you');
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    press('All steps');
    const sheet = within(screen.getByRole('dialog', { name: 'All steps' }));
    fireEvent.click(sheet.getByRole('button', { name: /Executor/ }));
    expect(stepHeading()).toBe('Your executor');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows what the rules say about a step once it is answered', async () => {
    const working = workingFromAnswers(simpleWill());
    working.testator.idNumber = '8001015009080';
    await openWith(working, '/dashboard/estate-planning/will?step=you');
    const list = within(screen.getByRole('list', { name: 'About your answers' }));
    expect(list.getByText('To fix')).toBeTruthy();
  });
});

describe('keeping the answers', () => {
  it('saves a change a moment after it is made, and says so', async () => {
    open();
    await screen.findByRole('heading', { name: 'About you' });
    vi.useFakeTimers();

    fireEvent.change(screen.getByLabelText('Your full name'), {
      target: { value: 'Thandi N. Mokoena' },
    });
    expect(saveAnswers).not.toHaveBeenCalled();
    expect(screen.queryByText(/We filled in what your profile says/)).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    });
    expect(saveAnswers).toHaveBeenCalledTimes(1);
    expect(lastSaved().testator.fullName).toBe('Thandi N. Mokoena');
    expect(lastSaved().schemaVersion).toBe(emptyWorking().schemaVersion);
    expect(screen.getAllByText('Your answers are saved').length).toBeGreaterThan(0);
  });

  it('sends several quick changes as one save', async () => {
    open();
    await screen.findByRole('heading', { name: 'About you' });
    vi.useFakeTimers();
    const name = screen.getByLabelText('Your full name');
    fireEvent.change(name, { target: { value: 'T' } });
    fireEvent.change(name, { target: { value: 'Th' } });
    fireEvent.change(name, { target: { value: 'Thandi' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    });
    expect(saveAnswers).toHaveBeenCalledTimes(1);
    expect(lastSaved().testator.fullName).toBe('Thandi');
  });

  it('says when a save failed, and sends the answers again with the next change', async () => {
    open();
    await screen.findByRole('heading', { name: 'About you' });
    vi.useFakeTimers();
    saveAnswers.mockRejectedValueOnce(new WillsApiError('offline', 0, 'NETWORK'));

    fireEvent.change(screen.getByLabelText('Your full name'), { target: { value: 'Thandi M' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    });
    expect(screen.getAllByText('Your last answers are not saved yet').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Where you live'), {
      target: { value: '14 Jacaranda Street, Pretoria, 0181' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);
    });
    expect(saveAnswers).toHaveBeenCalledTimes(2);
    expect(lastSaved().testator).toMatchObject({
      fullName: 'Thandi M',
      address: '14 Jacaranda Street, Pretoria, 0181',
    });
  });

  it('saves at once when the person moves to another step', async () => {
    await openWith(workingFromAnswers(simpleWill()), '/dashboard/estate-planning/will?step=you');
    fireEvent.change(screen.getByLabelText('Your full name'), { target: { value: 'Thandi M' } });
    press('Continue');
    await waitFor(() => expect(saveAnswers).toHaveBeenCalledTimes(1));
    expect(lastSaved().testator.fullName).toBe('Thandi M');
  });
});

describe('the executor', () => {
  it('names the firm and its fee, and asks for a co-executor only when one is wanted', async () => {
    const working = workingFromAnswers(simpleWill());
    working.coExecutor = { wanted: null, personId: '' };
    await openWith(working, '/dashboard/estate-planning/will?step=executor');

    expect(screen.getByText(/Wealthfront \(Pty\) Ltd, trading as Navigate Wealth/)).toBeTruthy();
    expect(screen.getByText(/3\.5% of the\s+gross value/)).toBeTruthy();
    expect(screen.queryByText('Who should be your co-executor?')).toBeNull();

    fireEvent.click(screen.getByLabelText('Yes'));
    expect(screen.getByText('Who should be your co-executor?')).toBeTruthy();
  });
});
