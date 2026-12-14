/**
 * A visitor's answers to the will questionnaire, kept on their own device
 * until they sign in.
 *
 * The questionnaire can be answered from the Get a Quote page before there is
 * an account. Those answers are kept here, in this browser only, and nowhere
 * else. Once the person signs in, the will builder takes them over: it saves
 * them to the person's account and forgets them here (`useWillQuestionnaire`).
 *
 * They hold personal details (names, identity numbers, the family), so they
 * are not kept for long: a copy older than `VISITOR_WILL_DAYS` is read as
 * nothing and removed. The person can also forget them at any time.
 *
 * Nothing here throws. Storage that is full, blocked or holds something else
 * reads as no answers, which costs the person some typing, no more.
 */
import { readWorking, type WillWorking } from '../../shared/wills/questionnaire/working';

export const VISITOR_WILL_KEY = 'nw.will.visitor.v1';

/** The visitor's questionnaire, on the Get a Quote page. */
export const VISITOR_WILL_PATH = '/get-quote/estate-planning/will';

/**
 * Where someone who has just signed in goes when no page asked for them:
 * back to the questionnaire's review, if they answered it on this device.
 */
export function visitorWillReturn(now: number = Date.now()): string | null {
  return loadVisitorWill(now) ? `${VISITOR_WILL_PATH}?step=review` : null;
}

/** How long a visitor's answers are kept on the device. */
export const VISITOR_WILL_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

interface Kept {
  savedAt: number;
  working: unknown;
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function forgetVisitorWill(): void {
  try {
    storage()?.removeItem(VISITOR_WILL_KEY);
  } catch {
    // Nothing to forget, or storage refused: either way nothing is kept.
  }
}

/** The visitor's answers, or `null` when there are none, or they are too old. */
export function loadVisitorWill(now: number = Date.now()): WillWorking | null {
  let raw: string | null;
  try {
    raw = storage()?.getItem(VISITOR_WILL_KEY) ?? null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const kept = JSON.parse(raw) as Partial<Kept> | null;
    const savedAt = typeof kept?.savedAt === 'number' ? kept.savedAt : NaN;
    if (!(now - savedAt >= 0 && now - savedAt < VISITOR_WILL_DAYS * DAY_MS)) {
      forgetVisitorWill();
      return null;
    }
    return readWorking(kept?.working);
  } catch {
    forgetVisitorWill();
    return null;
  }
}

/** Keeps the visitor's answers. Resolves to whether they are kept. */
export function saveVisitorWill(working: WillWorking, now: number = Date.now()): boolean {
  try {
    const store = storage();
    if (!store) return false;
    const kept: Kept = { savedAt: now, working };
    store.setItem(VISITOR_WILL_KEY, JSON.stringify(kept));
    return true;
  } catch {
    return false;
  }
}
