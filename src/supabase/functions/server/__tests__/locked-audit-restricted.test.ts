/**
 * The locked module's audit entries stay off the shared audit trail.
 *
 * Every `AdminAuditService.record` call under `server/locked/` must pass
 * `restricted: true`. The database functions the audit trail screen reads
 * through leave restricted entries out (pinned in
 * admin-audit-repository.test.ts), so this flag is what keeps those entries
 * off the screen and out of its export. A new call in that folder without it
 * would put the module's activity in front of every admin.
 *
 * Every router in that folder must also mark its requests restricted before
 * anything else runs. The server writes an entry for a staff request that no
 * handler recorded (`recordStaffRequest`), and for those the mark is the only
 * thing that keeps the entry restricted.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const LOCKED_DIR = join(process.cwd(), 'src/supabase/functions/server/locked');

/** The argument object of each `AdminAuditService.record({ ... })` call in `source`. */
function recordCalls(source: string): string[] {
  const calls: string[] = [];
  const marker = 'AdminAuditService.record(';
  let from = 0;
  for (;;) {
    const start = source.indexOf(marker, from);
    if (start === -1) return calls;
    let depth = 0;
    let end = start + marker.length - 1;
    for (; end < source.length; end++) {
      if (source[end] === '(') depth++;
      else if (source[end] === ')' && --depth === 0) break;
    }
    calls.push(source.slice(start, end + 1));
    from = end;
  }
}

describe('locked module audit entries', () => {
  const files = readdirSync(LOCKED_DIR).filter((name) => name.endsWith('.ts'));
  const withCalls = files
    .map((name) => ({
      name,
      calls: recordCalls(
        readFileSync(join(LOCKED_DIR, name), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''),
      ),
    }))
    .filter((file) => file.calls.length > 0);

  it('finds the calls it is meant to check', () => {
    // If this drops to zero the scan has gone blind, not the module quiet.
    expect(withCalls.map((file) => file.name).sort()).toEqual(
      ['issuing-routes.ts', 'refund-clusters-routes.ts', 'treasury-routes.ts'].sort(),
    );
  });

  it.each(withCalls)('$name records every entry as restricted', ({ calls }) => {
    for (const call of calls) {
      expect(call).toMatch(/restricted:\s*true/);
    }
  });
});

describe('locked module requests', () => {
  const routers = readdirSync(LOCKED_DIR)
    .filter((name) => name.endsWith('-routes.ts'))
    .map((name) => ({
      name,
      code: readFileSync(join(LOCKED_DIR, name), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''),
    }));

  it('finds the routers it is meant to check', () => {
    expect(routers.map((router) => router.name).sort()).toEqual(
      ['issuing-routes.ts', 'refund-clusters-routes.ts', 'treasury-routes.ts'].sort(),
    );
  });

  it.each(routers)(
    '$name marks every request restricted before the guard and every route',
    ({ code }) => {
      const mark = code.search(
        /app\.use\('\*', async \(_c, next\) => \{\s*noteRestrictedRequest\(\);/,
      );
      const guard = code.indexOf("app.use('*', requireSuperAdmin)");
      const firstRoute = code.search(/\bapp\.(get|post|put|patch|delete|all|on|route)\(/);
      expect(mark).toBeGreaterThan(-1);
      expect(guard).toBeGreaterThan(mark);
      expect(firstRoute).toBeGreaterThan(guard);
    },
  );
});
