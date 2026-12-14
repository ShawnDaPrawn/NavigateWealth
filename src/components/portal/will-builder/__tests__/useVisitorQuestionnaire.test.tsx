/**
 * The visitor's questionnaire state: open only while the builder is on, and
 * every answer kept on the device at once.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/useVisitorQuestionnaire.test.tsx
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { emptyWorking, type WillWorking } from '../../../../shared/wills/questionnaire/working';
import { loadVisitorWill, saveVisitorWill } from '../../../../utils/wills/visitorWill';

const status = vi.fn();

vi.mock('../../../../utils/wills/willsApi', async (original) => ({
  ...(await original<typeof import('../../../../utils/wills/willsApi')>()),
  willsApi: { status: () => status() },
}));

import { useVisitorQuestionnaire } from '../useVisitorQuestionnaire';

const rename = (fullName: string) => (working: WillWorking) => ({
  ...working,
  testator: { ...working.testator, fullName },
});

const fromQuote = () => {
  const working = emptyWorking();
  working.testator.fullName = 'Quote Name';
  return working;
};

async function open(start?: () => WillWorking) {
  const hook = renderHook(() => useVisitorQuestionnaire(start));
  await waitFor(() => expect(hook.result.current.phase).not.toBe('loading'));
  return hook;
}

beforeEach(() => status.mockResolvedValue({ enabled: true }));
afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('useVisitorQuestionnaire', () => {
  it('opens while the builder is on, on what the quote page gave', async () => {
    const { result } = await open(fromQuote);
    expect(result.current.phase).toBe('ready');
    expect(result.current.working.testator.fullName).toBe('Quote Name');
    expect(result.current.saveState).toBe('idle');
    // Nothing is kept until the visitor answers something.
    expect(loadVisitorWill()).toBeNull();
  });

  it('opens on what this device kept, ahead of the quote page', async () => {
    const kept = emptyWorking();
    kept.testator.fullName = 'Kept Name';
    saveVisitorWill(kept);
    const { result } = await open(fromQuote);
    expect(result.current.working.testator.fullName).toBe('Kept Name');
  });

  it('is unavailable while the builder is off', async () => {
    status.mockResolvedValue({ enabled: false });
    const { result } = await open();
    expect(result.current.phase).toBe('unavailable');
  });

  it('fails when the setting cannot be read, and opens on a second try', async () => {
    status.mockRejectedValueOnce(new Error('offline'));
    const { result } = await open();
    expect(result.current.phase).toBe('failed');
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.phase).toBe('ready'));
  });

  it('keeps each answer on the device at once', async () => {
    const { result } = await open();
    act(() => result.current.update(rename('Thandi Mokoena')));
    expect(result.current.saveState).toBe('saved');
    expect(loadVisitorWill()?.testator.fullName).toBe('Thandi Mokoena');
    await expect(result.current.saveNow()).resolves.toBe(true);
  });

  it('says so when the browser will not keep the answers', async () => {
    const { result } = await open();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    act(() => result.current.update(rename('Thandi Mokoena')));
    expect(result.current.saveState).toBe('failed');
    expect(result.current.working.testator.fullName).toBe('Thandi Mokoena');
    setItem.mockRestore();
  });

  it('forgets every answer on the device when starting again', async () => {
    const { result } = await open(fromQuote);
    act(() => result.current.update(rename('Changed')));
    await act(async () => {
      await result.current.startAgain();
    });
    expect(loadVisitorWill()).toBeNull();
    expect(result.current.working.testator.fullName).toBe('Quote Name');
    expect(result.current.saveState).toBe('idle');
  });

  it('has nothing of an account to bring over', async () => {
    const { result } = await open();
    expect(result.current.visitorAnswers).toBe('none');
    expect(result.current.fromProfile).toBe(false);
  });
});
