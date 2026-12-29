// @vitest-environment node
/**
 * Every address that our server puts into an email or a message must be a page.
 *
 * WHY THIS EXISTS. Until December 2026 the email that everybody gets once a
 * document is signed had a button "View in Portal". It led to `/portal`, which
 * has never been a page: they read "Page not found". Nothing fails when a page
 * is renamed or a link is mistyped on the server, because the two are never
 * built together, so this test compares them.
 *
 * WHEN THIS FAILS, it names the address and the file. Point it at a page that
 * `src/app/AppRoutes.tsx` knows, or add the page's route.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repoRoot = resolve(__dirname, '../..');
const read = (file: string) => readFileSync(resolve(repoRoot, file), 'utf8');

/** Names that stand for the address of the website, inside a template string. */
const SITE = /^(?:SITE_ORIGIN|SITE|siteUrl)$/;
const EXPRESSION = /\$\{((?:[^{}`'"]|'[^']*'|"[^"]*")*)\}/g;

/** The source with every `${…}` replaced: by the site's address, or by `{}` for "anything". */
function withoutExpressions(source: string): string {
  let text = source;
  for (let before = ''; before !== text;) {
    before = text;
    text = text.replace(EXPRESSION, (_, inside: string) =>
      SITE.test(inside.trim()) ? 'https://www.navigatewealth.co' : '{}',
    );
  }
  return text;
}

const sources = execFileSync(
  'git',
  ['ls-files', 'src/supabase/functions', 'supabase/functions', 'src/shared'],
  { cwd: repoRoot, encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__'))
  .map((file) => ({ file, text: withoutExpressions(read(file)) }));

const found = (pattern: RegExp, clean = (hit: string) => hit) =>
  sources.flatMap(({ file, text }) =>
    [...text.matchAll(pattern)].map(([, hit]) => ({ file, hit: clean(hit) })),
  );

const links = [
  ...found(/https?:\/\/(?:www\.)?navigatewealth\.co(\/[^\s'"`<>)\\|]*)/g),
  // What a push message opens.
  ...found(/\blink: ['"`](\/[^'"`]*)['"`]/g),
].map(({ file, hit }) => ({
  file,
  path: hit.replace(/[?#].*$/, '').replace(/[.,;:]+$/, '') || '/',
}));

/** A page's address, or a forwarded one, as a pattern: `/legal/:slug` takes any one part. */
const asPattern = (address: string) =>
  new RegExp(
    `^${address
      .replace(/[.()*+?^$|[\]\\]/g, '\\$&')
      .replace(/:[A-Za-z]+/g, '[^/]+')
      .replace(/\/$/, '')}/?$`,
  );

const pages = [...read('src/app/AppRoutes.tsx').matchAll(/\bpath="(\/[^"]*)"/g)].map(
  ([, path]) => path,
);
const forwarded = (JSON.parse(read('vercel.json')).rewrites as { source: string }[])
  .map(({ source }) => source)
  // The last one answers everything else with the app itself.
  .filter((source) => !source.includes('('));
const known = [...pages, ...forwarded].map(asPattern);

describe('addresses in the server’s emails and messages', () => {
  it('finds the links and the pages it is meant to compare', () => {
    expect(links.length).toBeGreaterThan(40);
    expect(pages).toEqual(expect.arrayContaining(['/', '/e-signatures', '/legal/:slug']));
  });

  it('are all pages of the site', () => {
    const lost = links.filter(({ path }) => !known.some((page) => page.test(path)));
    expect(lost).toEqual([]);
  });

  it('name www, where the website itself answers', () => {
    // The address without www depends on the domain's DNS alone. In December 2026
    // it answered nobody, and every link that named it led to an error page.
    const newsletter = execFileSync('git', ['ls-files', 'templates/newsletter'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split('\n')
      .filter((file) => /\.(html|json)$/.test(file))
      .map((file) => ({ file, text: read(file) }));
    expect(newsletter).toHaveLength(2);
    const withoutWww = [...sources, ...newsletter].flatMap(({ file, text }) =>
      [...text.matchAll(/https?:\/\/navigatewealth\.co\/[^\s'"`<>)\\|]*/g)].map(([hit]) => ({
        file,
        hit,
      })),
    );
    expect(withoutWww).toEqual([]);
  });

  it('name an admin module that exists', () => {
    const types = read('src/components/admin/layout/types.ts');
    const union = /export type AdminModule =([^;]*);/.exec(types)![1];
    const modules = [...union.matchAll(/'([a-z-]+)'/g)].map(([, name]) => name);
    expect(modules).toContain('esign');
    const named = found(/\/admin\?module=([a-z-]+)/g);
    expect(named.length).toBeGreaterThan(15);
    expect(named.filter(({ hit }) => !modules.includes(hit))).toEqual([]);
  });
});
