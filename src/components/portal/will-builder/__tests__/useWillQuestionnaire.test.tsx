/**
 * The questionnaire's state: what it opens with, and how it keeps answers.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/useWillQuestionnaire.test.tsx
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { simpleWill } from '../../../../shared/wills/__tests__/fixtures';
import {
  workingFromAnswers,
  type WillWorking,
} from '../../../../shared/wills/questionnaire/working';

const savedAnswers = vi.fn();
const saveAnswers = vi.fn();
const getProfile = vi.fn();

vi.mock('../../../../utils/api/client', () => ({
  api: { get: (...args: unknown[]) => getProfile(...args) },
}));
vi.mock('../../../../utils/wills/willsApi', async (original) => ({
  ...(await original<typeof import('../../../../utils/wills/willsApi')>()),
  willsApi: {
    savedAnswers: () => savedAnswers(),
    saveAnswers: (working: unknown) => saveAnswers(working),
  },
}));

import { WillsApiError } from '../../../../utils/wills/willsApi';
import { SAVE_AFTER_MS, saToday, useWillQuestionnaire } from '../useWillQuestionnaire';

const KEPT = { updatedAt: '2026-12-12T08:00:00Z' };
const rename = (fullName: string) => (working: WillWorking) => ({
  ...working,
  testator: { ...working.testator, fullName },
});

/** Opens the hook and waits until it has loaded. */
async function open() {
  const hook = renderHook(() => useWillQuestionnaire('user-1'));
  await waitFor(() => expect(hook.result.current.phase).not.toBe('loading'));
  return hook;
}

beforeEach(() => {
  savedAnswers.mockResolvedValue({ answers: null, updatedAt: null });
  saveAnswers.mockResolvedValue(KEPT);
  getProfile.mockResolvedValue({
    success: true,
    data: { firstName: 'Thandi', lastName: 'Mokoena' },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('saToday', () => {
  it('is the date in South Africa, which is ahead of UTC', () => {
    expect(saToday(new Date('2026-12-11T21:59:00Z'))).toBe('2026-12-11');
    expect(saToday(new Date('2026-12-11T22:00:00Z'))).toBe('2026-12-12');
  });
});

describe('opening', () => {
  it('waits for a signed-in person', () => {
    const { result } = renderHook(() => useWillQuestionnaire(undefined));
    expect(result.current.phase).toBe('loading');
    expect(savedAnswers).not.toHaveBeenCalled();
  });

  it('opens what was kept, and does not read the profile', async () => {
    savedAnswers.mockResolvedValue({ answers: workingFromAnswers(simpleWill()), ...KEPT });
    const { result } = await open();
    expect(result.current.phase).toBe('ready');
    expect(result.current.working.testator.fullName).toBe('Thandi Mokoena');
    expect(result.current.fromProfile).toBe(false);
    expect(result.current.saveState).toBe('saved');
    expect(result.current.reading.gaps).toEqual([]);
    expect(getProfile).not.toHaveBeenCalled();
  });

  it('reads what was kept tolerantly: an answer in a form it does not know is left open', async () => {
    savedAnswers.mockResolvedValue({
      answers: { testator: { fullName: 'Thandi Mokoena', domicile: 'the moon' } },
      ...KEPT,
    });
    const { result } = await open();
    expect(result.current.phase).toBe('ready');
    expect(result.current.working.testator.fullName).toBe('Thandi Mokoena');
    expect(result.current.working.testator.domicile).toBe('');
  });

  it('starts from the profile when nothing was kept, and keeps nothing yet', async () => {
    const { result } = await open();
    expect(result.current.working.testator.fullName).toBe('Thandi Mokoena');
    expect(result.current.fromProfile).toBe(true);
    expect(result.current.saveState).toBe('idle');
    expect(saveAnswers).not.toHaveBeenCalled();
  });

  it('starts unanswered when the profile cannot be read', async () => {
    getProfile.mockRejectedValue(new Error('offline'));
    const { result } = await open();
    expect(result.current.phase).toBe('ready');
    expect(result.current.working.testator.fullName).toBe('');
  });

  it('is unavailable while the builder is switched off for clients', async () => {
    savedAnswers.mockRejectedValue(new WillsApiError('Off', 403, 'WILL_BUILDER_OFF'));
    const { result } = await open();
    expect(result.current.phase).toBe('unavailable');
  });

  it('fails on any other refusal, and opens when asked again', async () => {
    savedAnswers.mockRejectedValueOnce(new WillsApiError('Bad gateway', 502, 'REQUEST_FAILED'));
    const { result } = await open();
    expect(result.current.phase).toBe('failed');
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
  });
});

describe('keeping answers', () => {
  it('saves a change a moment after it is made', async () => {
    const { result } = await open();
    vi.useFakeTimers();
    act(() => result.current.update(rename('Thandi M')));
    expect(result.current.working.testator.fullName).toBe('Thandi M');
    expect(result.current.fromProfile).toBe(false);
    expect(saveAnswers).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS));
    expect(saveAnswers).toHaveBeenCalledTimes(1);
    expect(saveAnswers.mock.calls[0][0].testator.fullName).toBe('Thandi M');
    expect(result.current.saveState).toBe('saved');
  });

  it('sends several quick changes as one save, of the last of them', async () => {
    const { result } = await open();
    vi.useFakeTimers();
    act(() => result.current.update(rename('T')));
    await act(() => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS - 1));
    act(() => result.current.update(rename('Th')));
    await act(() => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS));
    expect(saveAnswers).toHaveBeenCalledTimes(1);
    expect(saveAnswers.mock.calls[0][0].testator.fullName).toBe('Th');
  });

  it('does nothing for a change that changes nothing', async () => {
    const { result } = await open();
    vi.useFakeTimers();
    act(() => result.current.update((working) => working));
    await act(() => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS * 2));
    expect(saveAnswers).not.toHaveBeenCalled();
    expect(result.current.fromProfile).toBe(true);
  });

  it('sends one save at a time: a change made during a save goes after it', async () => {
    const { result } = await open();
    let finishFirst: (value: unknown) => void = () => undefined;
    saveAnswers.mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)));

    act(() => result.current.update(rename('First')));
    let first: Promise<boolean> = Promise.resolve(false);
    act(() => {
      first = result.current.saveNow();
    });
    await waitFor(() => expect(result.current.saveState).toBe('saving'));

    act(() => result.current.update(rename('Second')));
    let second: Promise<boolean> = Promise.resolve(false);
    act(() => {
      second = result.current.saveNow();
    });
    expect(saveAnswers).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishFirst(KEPT);
      await first;
      await second;
    });
    expect(saveAnswers).toHaveBeenCalledTimes(2);
    expect(saveAnswers.mock.calls[1][0].testator.fullName).toBe('Second');
    expect(result.current.saveState).toBe('saved');
  });

  it('says when a save failed, and sends the answers again when asked', async () => {
    const { result } = await open();
    saveAnswers.mockRejectedValueOnce(new Error('offline'));
    act(() => result.current.update(rename('Thandi M')));

    let kept = true;
    await act(async () => {
      kept = await result.current.saveNow();
    });
    expect(kept).toBe(false);
    expect(result.current.saveState).toBe('failed');

    await act(async () => {
      kept = await result.current.saveNow();
    });
    expect(kept).toBe(true);
    expect(saveAnswers).toHaveBeenCalledTimes(2);
    expect(result.current.saveState).toBe('saved');
  });

  it('has nothing to send when nothing changed', async () => {
    const { result } = await open();
    let kept = false;
    await act(async () => {
      kept = await result.current.saveNow();
    });
    expect(kept).toBe(true);
    expect(saveAnswers).not.toHaveBeenCalled();
  });

  it('sends what was not saved yet when the page is left', async () => {
    const { result, unmount } = await open();
    act(() => result.current.update(rename('Thandi M')));
    expect(saveAnswers).not.toHaveBeenCalled();
    unmount();
    expect(saveAnswers).toHaveBeenCalledTimes(1);
    expect(saveAnswers.mock.calls[0][0].testator.fullName).toBe('Thandi M');
  });

  it('sends nothing on leaving when everything is kept', async () => {
    const { unmount } = await open();
    unmount();
    expect(saveAnswers).not.toHaveBeenCalled();
  });
});

describe('starting again', () => {
  it('forgets the answers on the server and starts from the profile', async () => {
    savedAnswers.mockResolvedValue({ answers: workingFromAnswers(simpleWill()), ...KEPT });
    const { result } = await open();
    act(() => result.current.update(rename('Someone Else')));

    await act(() => result.current.startAgain());
    expect(saveAnswers).toHaveBeenLastCalledWith(null);
    expect(result.current.working.testator.fullName).toBe('Thandi Mokoena');
    expect(result.current.working.people).toEqual([]);
    expect(result.current.fromProfile).toBe(true);
    expect(result.current.saveState).toBe('idle');
  });
});
