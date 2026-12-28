/**
 * Public-surface inventory (roadmap §7.2 / §7.3)
 * =============================================
 *
 * WHY THIS EXISTS
 * ---------------
 * `route-auth-classification.ts` records which routes are public, but it records
 * them as the sub-router sees them — `auth-signup.ts POST /signup`. The thing
 * that breaks when the public surface is got wrong is a URL:
 * `/make-server-91ed8379/auth-signup/signup`. Nothing joined the two, so the
 * inventory §7.3 needs — "the complete list of URLs that must keep working for
 * an unauthenticated caller" — did not actually exist in a usable form.
 *
 * This joins the classification registry to the 77-entry lazy mount table and
 * asserts the result is coherent, so the flip can be driven from evidence
 * instead of from a hand-written list. The roadmap is explicit that the
 * hand-written list is not to be trusted: "do not flip on this named list
 * alone."
 *
 * WHAT THIS DOES NOT DO
 * ---------------------
 * It does not flip anything. See the note in the roadmap §7.3 about why
 * `verify_jwt = true` is worth materially less than it looks here: the SPA
 * ships `publicAnonKey`, which IS a valid signed JWT, so the gateway check is
 * satisfied by anyone who reads the bundle. It blocks tokenless probing, not
 * anonymous access.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/public-surface-inventory.test.ts
 */
import { describe, it, expect } from 'vitest';
import { MOUNTS, PREFIX, publicUrls } from './helpers/public-surface.ts';
import { PUBLIC_BY_DESIGN_ROUTES } from './route-auth-classification.ts';

describe('public-surface inventory', () => {
  const { urls, unmounted } = publicUrls();

  it('discovers the lazy mount table', () => {
    // Guards against the regex silently breaking and reporting an empty map —
    // which would make every assertion below vacuously true.
    expect(MOUNTS.size).toBeGreaterThan(50);
  });

  it('resolves every public route to at least one real URL', () => {
    // A public route whose file is not in the mount table is either dead code or
    // a mount that was renamed without updating the classification. Both make
    // the inventory a lie, and the flip would be planned against a lie.
    expect(
      unmounted,
      `${unmounted.length} public route(s) belong to a file with no lazy mount — ` +
        'the module is unmounted (dead) or was renamed. Fix the mount or the ' +
        'classification before trusting this inventory.',
    ).toEqual([]);
    expect(urls.length).toBeGreaterThanOrEqual(PUBLIC_BY_DESIGN_ROUTES.length);
  });

  it('includes the routes a verify_jwt flip breaks first', () => {
    const all = urls.map((u) => `${u.method} ${u.url}`);
    // Account creation: the SPA posts here before any JWT exists. A flip that
    // forgets it breaks signup outright while every health probe stays green.
    expect(all).toContain('POST /make-server-91ed8379/auth-signup/signup');
    // Login: same bootstrap paradox.
    expect(all).toContain('POST /make-server-91ed8379/auth/login');
    // Lead generation — the revenue path.
    expect(all.some((u) => u.includes('/contact-form/'))).toBe(true);
    expect(all.some((u) => u.includes('/quote-request/'))).toBe(true);
    // Health, which is what a naive flip would test and wrongly call success.
    expect(all).toContain(`GET ${PREFIX}/health`);
  });

  it('never emits a malformed URL', () => {
    for (const u of urls) {
      expect(u.url.startsWith(PREFIX), `${u.file}: ${u.url}`).toBe(true);
      expect(u.url, `${u.file}: double slash in ${u.url}`).not.toMatch(/[^:]\/\//);
    }
  });

  it('is large enough to be the real surface, not a sample', () => {
    // 85 classified public routes across the mount table. If this collapses to a
    // handful, something upstream silently dropped entries and a flip planned
    // against it would take most of the public site offline.
    expect(urls.length).toBeGreaterThan(60);
  });
});

// A deliberate escape hatch for humans: `NW_PRINT_PUBLIC_SURFACE=1 npx vitest run
// src/supabase/functions/server/__tests__/public-surface-inventory.test.ts`
// prints the resolved inventory. The §7.3 flip should be planned against this
// output, not against a list anyone typed by hand.
describe('inventory dump (opt-in)', () => {
  it('prints the resolved public surface when asked', () => {
    const { urls } = publicUrls();
    if (process.env.NW_PRINT_PUBLIC_SURFACE) {
      const sorted = [...new Set(urls.map((u) => `${u.method} ${u.url}`))].sort();
      console.log(`\n${sorted.length} public URLs:\n${sorted.join('\n')}\n`);
    }
    expect(urls.length).toBeGreaterThan(0);
  });
});
