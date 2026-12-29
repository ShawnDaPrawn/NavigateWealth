import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isWebsiteRoute } from '../websiteRoute';

/** Every address of the app, and whether the router draws it as a page of the website. */
const routes = readFileSync('src/app/AppRoutes.tsx', 'utf8')
  .split(/<Route\s/)
  .slice(1)
  .map((route) => ({
    path: /path="([^"]+)"/.exec(route)![1],
    isWebsite: /forcePublicLayout|publicPage\(|<LinktreePage|<OGImageGeneratorPage/.test(route),
  }))
  // Log in is where the app starts, and it has its own page for a wrong address.
  .filter(({ path }) => path !== '/login' && path !== '*');

describe('which addresses are pages of the website', () => {
  it('knows every address of the router', () => {
    expect(routes.length).toBeGreaterThan(70);
    const wrong = routes.filter(
      ({ path, isWebsite }) => isWebsiteRoute(path.replace(/:\w+/g, 'x')) !== isWebsite,
    );
    expect(wrong).toEqual([]);
  });

  it('takes an address with a slash at its end for the same page', () => {
    expect(isWebsiteRoute('/services/')).toBe(true);
    expect(isWebsiteRoute('/dashboard/')).toBe(false);
  });

  it('leaves an address nobody thought of to the app', () => {
    expect(isWebsiteRoute('/legalese')).toBe(false);
    expect(isWebsiteRoute('/dashboard/estate-planning/will')).toBe(false);
  });
});
