// @vitest-environment node
// esbuild refuses to run under jsdom, whose TextEncoder is not Node's.
/**
 * A change to code that an Edge Function ships starts its deploy.
 *
 * The functions use code from outside their own folders: the shared rules, the
 * formatters. The deploy workflow named only half of those files, so a merge
 * that changed one of the others alone went live in the app, while the server
 * kept the old rule until something else was deployed.
 *
 * IF THIS FAILS: add the file to `paths` in
 * `.github/workflows/deploy-supabase-function.yml`, or move it to `src/shared`.
 *
 * Run: npx vitest run src/__tests__/deploy-trigger.test.ts
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const FUNCTIONS = 'supabase/functions';
const WORKFLOW = '.github/workflows/deploy-supabase-function.yml';

/** Every file of this repository that the functions are built from. */
async function shipped(): Promise<string[]> {
  const entryPoints = readdirSync(FUNCTIONS)
    .map((name) => `${FUNCTIONS}/${name}/index.ts`)
    .filter((entry) => existsSync(entry));
  const { metafile } = await build({
    entryPoints,
    outdir: 'unused',
    bundle: true,
    write: false,
    metafile: true,
    platform: 'neutral',
    format: 'esm',
    logLevel: 'silent',
    plugins: [
      {
        name: 'external-packages',
        setup(b) {
          b.onResolve({ filter: /^[^./]/ }, ({ kind, path }) =>
            kind === 'entry-point' ? undefined : { path, external: true },
          );
        },
      },
    ],
  });
  return Object.keys(metafile.inputs);
}

function startsDeploy(file: string, paths: string[]): boolean {
  return paths.some((path) =>
    path.endsWith('/**') ? file.startsWith(path.slice(0, -2)) : file === path,
  );
}

describe('the deploy workflow', () => {
  it('starts for every file that a function ships', async () => {
    const trigger = readFileSync(WORKFLOW, 'utf8').split('\njobs:')[0];
    const paths = [...trigger.matchAll(/^\s+- '([^']+)'$/gm)].map(([, path]) => path);
    const files = await shipped();

    expect(files).toContain('src/supabase/functions/server/index.tsx');
    expect(files).toContain('src/supabase/functions/wills/app.ts');
    expect(files.length).toBeGreaterThan(400);
    expect(files.filter((file) => !startsDeploy(file, paths))).toEqual([]);
  });
});
