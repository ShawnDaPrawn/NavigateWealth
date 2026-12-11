// @vitest-environment node
// esbuild refuses to run under jsdom, whose TextEncoder is not Node's.
/**
 * The will builder's function stays small, and stays out of the main function.
 *
 * The main Edge Function is at its deploy size limit (docs/STATUS.md,
 * "Standing constraints"), which is why the will builder has a function of
 * its own. Two imports would undo that, and neither fails anything else
 * before the merge:
 *
 *   - the main function importing the will code, which would put it over the
 *     limit (`edge-function-payload.test.ts` catches the size, this names the
 *     cause);
 *   - the `wills` function importing the main function's app or its route
 *     mounts, which would make it as large as the function it was split from.
 *
 * IF THIS FAILS: move what both functions need into a module of its own under
 * `src/supabase/functions/server` that imports no routes, and import that.
 *
 * Run: npx vitest run src/__tests__/wills-function-graph.test.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const SERVER = 'src/supabase/functions/server';
const ENTRY = 'src/supabase/functions/wills/index.ts';

/**
 * About a quarter of what the main function is held to, and three times what
 * this one is today (0.3 MB, unstripped). Importing the main app by accident
 * adds four megabytes, so the two cannot be confused.
 */
const MAX_BYTES = 1024 * 1024;

/** The local files the `wills` function imports, the way the deploy guard walks them. */
async function willsGraph(): Promise<string[]> {
  const result = await build({
    entryPoints: [ENTRY],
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
          b.onResolve({ filter: /^[^./]/ }, (args) => ({ path: args.path, external: true }));
        },
      },
    ],
  });
  return Object.keys(result.metafile.inputs);
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__' && entry.name !== 'node_modules') sourceFiles(path, out);
    } else if (/\.tsx?$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

describe('the wills function', () => {
  it('imports the will rules, the sign-in checks and no part of the main app', async () => {
    const graph = await willsGraph();

    expect(graph).toContain('src/shared/wills/assess.ts');
    expect(graph).toContain(`${SERVER}/auth-mw.ts`);

    const fromServer = graph
      .filter((file) => file.startsWith(`${SERVER}/`))
      .map((file) => file.slice(SERVER.length + 1));
    expect(
      fromServer.filter(
        (file) =>
          /^(create-app|index|lazy-router|mount-[a-z]+)\.tsx?$/.test(file) ||
          /-routes\.tsx?$/.test(file),
      ),
      'the wills function must not import the main app, its mounts or its routes',
    ).toEqual([]);
  });

  it('is a fraction of the size the main function is held to', async () => {
    const bytes = (await willsGraph()).reduce((total, file) => total + statSync(file).size, 0);

    expect(bytes).toBeGreaterThan(50 * 1024);
    expect(bytes, `the wills function's source is ${bytes} bytes`).toBeLessThan(MAX_BYTES);
  });
});

describe('the main function', () => {
  it('imports nothing from the will builder', () => {
    const importsWills = /from\s+'[^']*(?:shared\/wills|functions\/wills|\.\.\/wills)\//;
    const offenders = sourceFiles(SERVER)
      .filter((file) => importsWills.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SERVER, file));

    expect(offenders).toEqual([]);
  });
});
