/**
 * One way to authenticate
 * =======================
 *
 * WHY THIS RULE EXISTS — IT IS NOT ABOUT TIDINESS
 * -----------------------------------------------
 * Every module that verifies a bearer token itself is a place the canonical
 * implementation can drift away from, and one of them HAD drifted into a
 * privilege-escalation hole. `tasks-digest-routes.ts` resolved the caller's
 * role from `user.user_metadata?.role || user.user_metadata?.systemRole` and
 * granted admin on it. `user_metadata` is CLIENT-EDITABLE — any signed-in user
 * can call `supabase.auth.updateUser({ data: { role: 'admin' } })` — so that
 * check could be passed by anyone with an account. `resolveTrustedRole`
 * (constants.ts) refuses precisely this: it never reads a role from
 * user_metadata at all.
 *
 * The canonical path (`auth-mw.ts`) also applies `enforceAccountSecurity`, so a
 * deleted, suspended or stale-2FA account is rejected. Every hand-rolled copy
 * once skipped that: suspending an account does not invalidate a token that was
 * already issued, so a suspended person kept the assistants and the needs
 * analyses for as long as theirs stayed valid.
 *
 * The last four copies went in January 2027. There are none to count any more.
 *
 * WHEN THIS FAILS
 * ---------------
 * Use `requireAuth` / `requireAdmin` / `requireSuperAdmin` / `getAuthContext`
 * from `auth-mw.ts`, or `verifyBearer` where there is no request to read the
 * header from. The signer's token and the scheduled jobs' shared secret are
 * other schemes, and do not ask Supabase who a token belongs to.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** All eight functions: the code of each, and the small files that start them. */
const REPO_ROOT = resolve(SERVER_DIR, '../../../..');
const FUNCTION_DIRS = ['src/supabase/functions', 'supabase/functions'];

function listServerFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      listServerFiles(full, acc);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

/** Every file that asks Supabase who a token belongs to. */
const verifiers = FUNCTION_DIRS.flatMap((dir) => listServerFiles(join(REPO_ROOT, dir)))
  .filter((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .some((line) => /auth\.getUser\(/.test(line) && !/^\s*(\*|\/\/|\/\*)/.test(line)),
  )
  .map((file) => relative(REPO_ROOT, file));

describe('who checks a token', () => {
  it('is auth-mw.ts, and nobody else', () => {
    expect(verifiers).toEqual(['src/supabase/functions/server/auth-mw.ts']);
  });
});

describe('the anon key is not an admin credential (S1)', () => {
  /**
   * P1.2's original instruction was to delete an anon-key-as-admin branch in
   * `fna-auth.ts`. By the time it came up the branch was already gone — but
   * "already gone" is not a guarantee, and the shape it took (compare the
   * bearer token against an env key, mint a synthetic admin) is easy to
   * reintroduce as a convenience. This is the gate that stops that.
   */
  it('finds the env reads it is scanning for (analysis sanity check)', () => {
    // security-shared legitimately reads the anon key to build a password
    // verifier for signInWithPassword. If this stops matching, the check below
    // is scanning nothing.
    const shared = readFileSync(join(SERVER_DIR, 'security-shared.ts'), 'utf8');
    expect(shared).toContain('SUPABASE_ANON_KEY');
  });

  it('never compares a bearer token against an anon key', () => {
    const offending: string[] = [];
    for (const file of listServerFiles(SERVER_DIR)) {
      const src = readFileSync(file, 'utf8');
      const lines = src.split('\n');
      lines.forEach((line, i) => {
        const trimmed = line.trimStart();
        if (trimmed.startsWith('*') || trimmed.startsWith('//') || trimmed.startsWith('/*')) return;
        // A token being tested against an anon key — in either order, and
        // whether by ===, includes, or a constant-time compare.
        if (!/ANON_KEY|anonKey|publicAnonKey/.test(line)) return;
        if (!/\btoken\b|\bauthHeader\b|\bbearer\b/i.test(line)) return;
        offending.push(`${file.slice(SERVER_DIR.length + 1)}:${i + 1}  ${trimmed}`);
      });
    }

    expect(
      offending,
      `A bearer token is being compared against the public anon key. The anon\n` +
        `key is shipped to every browser — treating it as a credential makes\n` +
        `every visitor whatever it authenticates as. That was S1.\n\n` +
        `Found:\n  ${offending.join('\n  ')}`,
    ).toEqual([]);
  });

  it('mints no synthetic admin identity from the FNA gateway', () => {
    // `isSyntheticAdminUser` checks for the literal id 'admin', which only ever
    // existed because the anon-key branch minted one. authenticateUser now
    // returns ids straight from Supabase Auth, which are UUIDs, and
    // FNAAuthUser is constructed nowhere else — so nothing can produce it.
    const fnaAuth = readFileSync(join(SERVER_DIR, 'fna-auth.ts'), 'utf8');
    const constructions = fnaAuth.match(/id:\s*'admin'/g) ?? [];
    expect(constructions, "fna-auth must not construct a user with id 'admin'").toEqual([]);
  });
});
