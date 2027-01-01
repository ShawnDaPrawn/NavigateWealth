// @vitest-environment jsdom
/**
 * A visitor's answers kept on their device: kept, read back, too old, and
 * storage that holds something else or refuses.
 *
 * Run: npx vitest run src/utils/wills/__tests__/visitorWill.test.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { emptyWorking } from '../../../shared/wills/questionnaire/working';
import {
  VISITOR_WILL_DAYS,
  VISITOR_WILL_KEY,
  VISITOR_WILL_PATH,
  forgetVisitorWill,
  loadVisitorWill,
  saveVisitorWill,
  visitorWillReturn,
} from '../visitorWill';

const NOW = Date.UTC(2026, 11, 13, 10, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

function answered() {
  const working = emptyWorking();
  working.testator.fullName = 'Thandi Mokoena';
  return working;
}

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('visitorWill', () => {
  it('reads back what was kept', () => {
    expect(saveVisitorWill(answered(), NOW)).toBe(true);
    expect(loadVisitorWill(NOW + DAY)?.testator.fullName).toBe('Thandi Mokoena');
  });

  it('reads nothing when nothing was kept', () => {
    expect(loadVisitorWill(NOW)).toBeNull();
  });

  it('forgets answers kept longer than the days allowed', () => {
    saveVisitorWill(answered(), NOW);
    expect(loadVisitorWill(NOW + VISITOR_WILL_DAYS * DAY)).toBeNull();
    expect(window.localStorage.getItem(VISITOR_WILL_KEY)).toBeNull();
  });

  it('forgets answers dated in the future, as a clock that moved back would leave', () => {
    saveVisitorWill(answered(), NOW + DAY);
    expect(loadVisitorWill(NOW)).toBeNull();
    expect(window.localStorage.getItem(VISITOR_WILL_KEY)).toBeNull();
  });

  it('forgets what is not its own shape', () => {
    window.localStorage.setItem(VISITOR_WILL_KEY, '{not json');
    expect(loadVisitorWill(NOW)).toBeNull();
    expect(window.localStorage.getItem(VISITOR_WILL_KEY)).toBeNull();

    window.localStorage.setItem(VISITOR_WILL_KEY, JSON.stringify({ working: {} }));
    expect(loadVisitorWill(NOW)).toBeNull();
  });

  it('reads a kept field of the wrong type as not answered', () => {
    window.localStorage.setItem(
      VISITOR_WILL_KEY,
      JSON.stringify({ savedAt: NOW, working: { testator: { fullName: 42 } } }),
    );
    expect(loadVisitorWill(NOW)?.testator.fullName).toBe('');
  });

  it('forgets on request', () => {
    saveVisitorWill(answered(), NOW);
    forgetVisitorWill();
    expect(loadVisitorWill(NOW)).toBeNull();
  });

  it('says so when storage refuses, and throws nothing', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(saveVisitorWill(answered(), NOW)).toBe(false);
    expect(loadVisitorWill(NOW)).toBeNull();
    expect(() => forgetVisitorWill()).not.toThrow();
  });
});

describe('visitorWillReturn', () => {
  it('sends someone who answered on this device back to the review', () => {
    saveVisitorWill(answered(), NOW);
    expect(visitorWillReturn(NOW)).toBe(`${VISITOR_WILL_PATH}?step=review`);
  });

  it('sends nobody anywhere when nothing, or nothing recent, is kept', () => {
    expect(visitorWillReturn(NOW)).toBeNull();
    saveVisitorWill(answered(), NOW);
    expect(visitorWillReturn(NOW + VISITOR_WILL_DAYS * DAY)).toBeNull();
  });
});
