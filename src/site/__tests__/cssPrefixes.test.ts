/**
 * Stylesheets outside the public site must not define the service pages'
 * classes.
 *
 * Vite bundles every imported stylesheet globally. The error and "new version"
 * screen (src/components/shared/status-screen.css) is imported by
 * ErrorBoundary, so it loads on every page, and from 2026-11-24 it used the
 * service pages' `nws` prefix: its `.nws { text-align: center }`, its
 * `.nws-lead { max-width: 36ch; margin: auto }` and its absolutely placed
 * 28px `.nws-badge` landed on the service pages' hero, centring the copy and
 * throwing the hero badge under the photo.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..');
const SITE_STYLES = join(SRC, 'site', 'styles');

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

/** Class names a stylesheet defines in its selectors (comments removed). */
function classesIn(css: string): Set<string> {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = code.match(/[^{}]+(?=\{)/g) ?? [];
  const names = new Set<string>();
  for (const selector of selectors) {
    for (const m of selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.add(m[1]);
  }
  return names;
}

/** The service pages' prefix: `nws`, `nws-…` and `nws--…`, not `nwss`. */
const isServicePageClass = (name: string) => name === 'nws' || name.startsWith('nws-');

describe('CSS class prefixes', () => {
  it('only the site stylesheets define the service pages’ nws classes', () => {
    const offenders = cssFiles(SRC)
      .filter((file) => !file.startsWith(SITE_STYLES))
      .flatMap((file) =>
        [...classesIn(readFileSync(file, 'utf8'))]
          .filter(isServicePageClass)
          .map((name) => `${relative(SRC, file)}: .${name}`),
      );
    expect(offenders).toEqual([]);
  });

  it('the status screen’s classes all carry its own prefix', () => {
    const css = readFileSync(join(SRC, 'components', 'shared', 'status-screen.css'), 'utf8');
    const foreign = [...classesIn(css)].filter(
      (name) => !name.startsWith('nwss') && !name.startsWith('nwl-'),
    );
    expect(foreign).toEqual([]);
  });
});
