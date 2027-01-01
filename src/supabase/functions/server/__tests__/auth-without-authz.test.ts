/**
 * Signed in, and then ignored (P1.4 / S6, S7)
 * ===========================================
 *
 * `await getAuthContext(c)` with the result thrown away means the handler
 * proved WHO the caller is and then ignored it. On a route keyed by a resource
 * id, that is authentication standing in for authorization: any logged-in user
 * can act on any resource whose id they know.
 *
 * That was not hypothetical. Eight e-sign download/audit handlers wrote
 * `const _ctx = await getAuthContext(c)` — the underscore an explicit
 * acknowledgement that the answer was unused — and served any envelope's
 * signed PDF, audit trail, certificate, evidence pack or field definitions to
 * any authenticated caller.
 *
 * The FNA family was worse: 33 handlers across risk, medical, retirement, tax,
 * investment, estate, wills, and the two AI chat services called
 * `await authenticateUser(...)` and threw the user away, then read, wrote or
 * deleted whatever `:clientId` / `:fnaId` / `:willId` the caller named. Any
 * signed-in account could read any client's cover analysis, medical FNA, will,
 * or tax documents. Both halves fixed in P1.4.
 *
 * WHAT IS LEFT
 * ------------
 * Two handlers, listed below: they say whether an API key is set, and take no id.
 * The last 27 others stood behind `requireAdmin` and checked the same token a second
 * time. They went in January 2027, and with them the count that used to stand here.
 *
 * WHEN THIS FAILS
 * ---------------
 * If your route takes an id, resolve ownership: `requireOwnedEnvelope` for
 * e-sign, `requireClientAccess` for client-scoped routes, or an explicit
 * `isAdmin || userId === callerId` check (the reference implementation is in
 * client-portal-routes.ts). If being signed in is the whole check, say so with the
 * `requireAuth` guard in front of the handler, where a reader and the other tests see it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** `GET /status` of each: is an API key set? */
const MEANT_TO = { 'tax-agent-routes.ts': 1, 'will-chat-routes.ts': 1 };

/**
 * A discarded auth result: a bare `await <gateway>(...)` statement, or one bound
 * to a deliberately-unused `_`-prefixed name.
 *
 * BOTH gateways are counted. `getAuthContext` is the auth-mw one; the FNA family
 * uses `authenticateUser` instead, and when this test only knew about the
 * first it reported a clean 31 while 33 FNA handlers were discarding through the
 * second — a gate measuring half the surface it appeared to cover.
 */
const GATEWAYS = ['getAuthContext', 'authenticateUser'];
const DISCARDED = GATEWAYS.flatMap((fn) => [
  new RegExp(`^\\s*await ${fn}\\(.*\\);\\s*$`),
  new RegExp(`const\\s+_\\w*\\s*=\\s*await ${fn}\\(`),
]);

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      walk(full, acc);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

const found: Record<string, number> = {};
for (const file of walk(SERVER_DIR)) {
  const count = readFileSync(file, 'utf8')
    .split('\n')
    .filter(
      (line) => !/^\s*(\*|\/\/|\/\*)/.test(line) && DISCARDED.some((p) => p.test(line)),
    ).length;
  if (count > 0) found[relative(SERVER_DIR, file)] = count;
}

describe('handlers that sign the caller in and ignore who it is', () => {
  it('are the two that take no id', () => {
    expect(found).toEqual(MEANT_TO);
  });
});
