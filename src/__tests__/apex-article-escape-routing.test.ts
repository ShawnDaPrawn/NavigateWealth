/**
 * The apex host must SERVE article pages, not redirect them to www.
 * =================================================================
 *
 * Article notification emails link to the apex (`navigatewealth.co`) on purpose:
 * it is the one Navigate Wealth host outside the installed PWA's scope, so
 * Android opens those links in a browser instead of handing them to the app.
 *
 * That only holds if the apex answers the article URL itself. Android applies
 * installed-app link capture to server redirects as well as to the tapped URL,
 * so an apex link that 301s to `www` — every path of which is inside the PWA's
 * scope — is handed to the app anyway. When that happened, the client watched the
 * browser and the app trade the link back and forth.
 *
 * "Open in browser", under a page of the website that is open in the installed
 * app, leads to the apex for the same reason, with any page and a marker that the
 * redirects let pass.
 *
 * These tests pin both exclusions. They read `vercel.json` and check which apex
 * addresses are redirected, so deleting or loosening one of them fails here rather
 * than in someone's inbox.
 *
 * NOTE ON FIDELITY: `toMatcher` implements the small path-to-regexp subset these
 * sources actually use (a literal, optionally ending in one `:name(<pattern>)`
 * parameter). It models Vercel's matching, it does not execute it — this suite
 * proves the config still says what it is meant to say, not that Vercel's router
 * agrees. The deploy check for that is in `docs/runbooks/deployment.md`.
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import vercelConfig from '../../vercel.json';
import { browserAddress } from '../utils/pwa/browserAddress';

const APEX_HOST = 'navigatewealth.co';
const WWW_ORIGIN = 'https://www.navigatewealth.co';

interface VercelRedirect {
  source: string;
  destination: string;
  statusCode?: number;
  has?: { type: string; value: string }[];
  missing?: { type: string; key: string; value: string }[];
}

function escapeLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toMatcher(source: string): RegExp {
  const parameterised = source.match(/^(.*?):[A-Za-z0-9_]+\((.*)\)$/);
  if (!parameterised) return new RegExp(`^${escapeLiteral(source)}$`);
  const [, prefix, pattern] = parameterised;
  return new RegExp(`^${escapeLiteral(prefix)}(?:${pattern})$`);
}

const apexRedirects = (vercelConfig.redirects as VercelRedirect[]).filter((redirect) =>
  redirect.has?.some((condition) => condition.type === 'host' && condition.value === APEX_HOST),
);

function isRedirectedFromApex(address: string): boolean {
  const { pathname, searchParams } = new URL(address, `https://${APEX_HOST}`);
  return apexRedirects.some(
    ({ source, missing = [] }) =>
      toMatcher(source).test(pathname) &&
      missing.every(({ type, key, value }) => type === 'query' && searchParams.get(key) !== value),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('apex host redirects', () => {
  it('leaves article pages on the apex so the PWA can never capture them', () => {
    expect(isRedirectedFromApex('/resources/article/some-insight')).toBe(false);
    expect(isRedirectedFromApex('/resources/article/two-percent-rule')).toBe(false);
  });

  it('leaves any page there that the installed app sends to the browser', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 200 }));
    for (const page of ['/', '/services', '/legal/privacy?from=mail#cookies']) {
      const address = await browserAddress(page);
      expect(address).toContain(`https://${APEX_HOST}/`);
      expect(isRedirectedFromApex(address!), page).toBe(false);
    }
  });

  it('serves the scripts of those pages itself, so that each of them runs once', () => {
    // Behind a redirect every script had two addresses, and the browser ran it
    // twice: two copies of the app fought over one page (seen in Chrome).
    expect(isRedirectedFromApex('/assets/index-abc123.js')).toBe(false);
    expect(isRedirectedFromApex('/assets/vendor-react-abc123.js')).toBe(false);
    expect(isRedirectedFromApex('/assets/index-abc123.css')).toBe(false);
  });

  it('still sends every other apex path to the canonical www host', () => {
    for (const path of [
      '/',
      '/about',
      '/contact',
      '/login',
      '/resources',
      '/resources/article', // the bare prefix is not an article
      '/resources/articles-roundup',
      '/legal/privacy',
    ]) {
      expect(isRedirectedFromApex(path), `${path} should redirect to www`).toBe(true);
    }
  });

  it('redirects permanently to the www origin', () => {
    expect(apexRedirects.length).toBeGreaterThan(0);
    for (const redirect of apexRedirects) {
      expect(redirect.destination.startsWith(WWW_ORIGIN)).toBe(true);
      expect(redirect.statusCode).toBe(301);
    }
  });

  it('carves the exclusion out by path rather than by listing slugs', () => {
    // A slug allowlist would silently strand every article published after it.
    const catchAll = apexRedirects.find((redirect) =>
      redirect.source.includes('resources/article'),
    );
    expect(catchAll?.source).toContain('(?!resources/article/|');
  });
});

describe('vercel.json routing format', () => {
  it('never carries a legacy "routes" array, which would silently disable redirects', () => {
    // Vercel treats the legacy `routes` key as mutually exclusive with
    // `redirects`, `headers` and `rewrites`. When both were present
    // (2026-09-05 → 2026-09-20) the build succeeded and production ran on
    // `routes` alone: every apex redirect above was dead configuration.
    // See docs/INCIDENTS.md (2026-09-20).
    expect(vercelConfig).not.toHaveProperty('routes');
  });

  it('keeps the SPA fallback as a rewrite so it composes with the redirects', () => {
    const rewrites = (vercelConfig as { rewrites?: { source: string; destination: string }[] })
      .rewrites;
    expect(rewrites?.some((r) => r.destination === '/index.html')).toBe(true);
  });
});
