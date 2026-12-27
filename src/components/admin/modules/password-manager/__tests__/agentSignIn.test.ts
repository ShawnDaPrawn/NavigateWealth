import { describe, expect, it } from 'vitest';
import type { VaultConnection } from '../../../../../shared/password-manager';
import { signInProblem } from '../agentSignIn';

const NOW = Date.parse('2026-12-27T08:00:00Z');
const agent = (over: Partial<VaultConnection> = {}): VaultConnection => ({
  id: 'c1',
  name: 'Claude',
  tool: 'claude',
  serviceIds: null,
  passwords: 'ask',
  redirectUri: 'https://claude.ai/api/mcp/auth_callback',
  status: 'active',
  createdAt: '2026-11-26T11:48:00Z',
  expiresAt: '2027-11-26T11:48:00Z',
  lastUsed: '2026-12-26T11:40:00Z',
  signInEnds: '2026-12-28T16:13:00Z',
  renewsSignIn: false,
  ...over,
});

describe('signInProblem', () => {
  it('says when and where to sign in again once the sign-in has ended', () => {
    // As Claude stood on 27 December 2026: refused for a day, and shown as
    // connected until November 2027.
    const problem = signInProblem(agent({ signInEnds: '2026-12-26T11:49:30Z' }), NOW);
    expect(problem?.label).toBe('Sign in again');
    expect(problem?.help).toMatch(/ended on 26 Dec 2026, so it can do nothing here/);
    expect(problem?.help).toMatch(/In Claude, open Settings → Connectors/);
    expect(problem?.help).toMatch(/keeps the same Client ID and secret/);
  });

  it('is silent while an agent can work', () => {
    expect(signInProblem(agent(), NOW)).toBeNull();
    // It renews its own sign-in, so an old one only means it has not called lately.
    expect(
      signInProblem(agent({ signInEnds: '2026-12-26T11:49:30Z', renewsSignIn: true }), NOW),
    ).toBeNull();
    // A bearer token lasts as long as the connection.
    expect(
      signInProblem(agent({ redirectUri: '', signInEnds: '2027-11-26T11:48:00Z' }), NOW),
    ).toBeNull();
    // A server that does not say yet.
    expect(signInProblem(agent({ signInEnds: undefined }), NOW)).toBeNull();
  });

  it('tells a sign-in nobody finished from a connection that is over', () => {
    const waiting = signInProblem(agent({ tool: 'chatgpt', signInEnds: null }), NOW);
    expect(waiting?.label).toBe('Not signed in');
    expect(waiting?.help).toMatch(/In ChatGPT, open Settings → Apps & Connectors/);
    const over = signInProblem(
      agent({ expiresAt: '2026-12-01T00:00:00Z', renewsSignIn: true }),
      NOW,
    );
    expect(over?.label).toBe('Ended');
    expect(over?.help).toMatch(/connection ended on 01 Dec 2026/);
  });
});
