import { createKvRepository } from './kv-repository.ts';

interface Challenge {
  revision: string;
  sessionId: string;
  expiresAt: string;
  attempts: number;
  code: string;
}

// Preserve one outstanding code per account. A consumed entry retains no code
// or session identifier. A resend replaces it at the same key.
const records = createKvRepository<Challenge | { consumed: true }>('2fa:');
const key = (userId: string) => userId + ':code';

export const loginChallenges = {
  async issue(userId: string, sessionId: string, code: string) {
    const challenge: Challenge = {
      revision: crypto.randomUUID(),
      sessionId,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      attempts: 0,
      code,
    };
    await records.put(key(userId), challenge);
    return challenge;
  },

  async current(userId: string, sessionId: string) {
    const row = await records.get(key(userId));
    if (!row || 'consumed' in row || !row.revision || row.sessionId !== sessionId) return null;
    return row;
  },

  // The verification, a second submission, a failed attempt and a resend
  // may overlap. Only the writer observing the current revision can change it.
  async failedAttempt(userId: string, old: Challenge) {
    const next = { ...old, revision: crypto.randomUUID(), attempts: old.attempts + 1 };
    return (await records.putIf(key(userId), next, 'revision', old.revision)) ? next : null;
  },

  consume(userId: string, challenge: Challenge) {
    return records.putIf(key(userId), { consumed: true }, 'revision', challenge.revision);
  },
};
