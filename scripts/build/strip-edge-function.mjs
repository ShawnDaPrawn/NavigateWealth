/**
 * Shrink the Edge Function payload before `supabase functions deploy`.
 * ============================================================================
 *
 * WHY THIS EXISTS
 * ---------------
 * On 2026-08-30 the deploy started failing with
 *
 *   413: Function source code exceeds the maximum deployment size (5 MB)
 *
 * The deploy uploads every module in the entrypoint's import graph as source —
 * 500 files, 4.44 MB — and Supabase measures that payload ~15% above raw file
 * bytes. The graph had been creeping toward the ceiling for weeks (4.28 MB on
 * 27 Aug, 4.30 MB on 29 Aug); the Newsletter Studio module added 100 KB and
 * tipped it over. Nothing about that 100 KB is special: the next feature of any
 * size would have done the same.
 *
 * WHAT IT DOES
 * ------------
 * Runs every edge-reachable `.ts`/`.tsx` file through esbuild's transform,
 * which strips type annotations and comments and emits equivalent ESM. That is
 * exactly what Deno Deploy does to this code at runtime anyway — the types and
 * the 0.83 MB of comments are never executed. Result: 4.44 MB -> 3.22 MB, a 27%
 * cut that restores roughly a megabyte of headroom.
 *
 * WHY esbuild AND NOT A REGEX
 * ---------------------------
 * A regex comment-stripper corrupts any string containing `//` — every URL in
 * the codebase — and that failure mode ships silently to production. esbuild
 * parses the file properly, so a construct it cannot handle is a hard error
 * here rather than a broken function in production.
 *
 * WHY NOT BUNDLE INTO ONE FILE
 * ----------------------------
 * `mount-modules.ts` lazy-loads each router with a literal dynamic import, and
 * lazy-router.ts depends on those staying separate modules. Per-file transform
 * preserves the module graph exactly; bundling would not.
 *
 * SAFETY
 * ------
 * - Destructive: it rewrites files in place, so it refuses to run unless CI is
 *   set (a disposable runner checkout) or STRIP_EDGE_ALLOW_DIRTY=1 is explicit.
 * - Any transform failure exits non-zero and fails the deploy.
 * - A size assertion fails the deploy BEFORE upload if the payload is back near
 *   the ceiling, so the next occurrence is a clear message here instead of an
 *   opaque 413 from the API.
 * - `--check` measures and asserts the same thing without writing a file. The
 *   unit suite runs it (`src/__tests__/edge-function-payload.test.ts`), so a
 *   change that takes the payload over the guard fails before it merges. Until
 *   2026-12-07 the guard ran only in the deploy, after the merge: #620 passed
 *   every gate, merged, and then could not deploy.
 * - The workflow's existing blocking post-deploy smoke is the backstop: the
 *   deployed function must answer /health before the job is considered green.
 *
 * Verified 2026-08-30 by booting the stripped tree under Deno and confirming
 * /health returns the same 200 payload as the unstripped tree.
 */
import { build, stop, transformSync } from 'esbuild';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';

/** Roots the edge import graph can reach. */
const ROOTS = ['src/supabase/functions', 'src/shared', 'src/utils'];

/** The deployed function's entrypoint: the guard measures what it imports. */
const ENTRY = 'src/supabase/functions/server/index.tsx';

/** Never shipped (not in the import graph) — skipping keeps the run quick. */
const SKIP_DIRS = new Set(['__tests__', 'node_modules', '.git']);

/**
 * Fail the deploy if the stripped payload is still this large. Supabase's hard
 * limit is 5 MB, measured about 15% above raw bytes, so the true ceiling is
 * near 4.35 MB of source.
 *
 * Raised from 4.0 to 4.25 on 2026-11-29. The Compliance module took the
 * payload to 4.01 MB and the old guard refused a deploy that Supabase would
 * have accepted, leaving the SPA live against a server that did not have its
 * routes. 4.25 MB measures about 4.9 MB: inside the limit, with little to
 * spare. This is the last time the guard can move. The next step is to split
 * the function (see supabase/config.toml), not to raise this again.
 */
const MAX_PAYLOAD_MB = 4.25;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path, out);
    } else if (['.ts', '.tsx'].includes(extname(entry.name))) {
      out.push(path);
    }
  }
  return out;
}

/**
 * This rewrites source files in place and cannot be undone except with git.
 * That is fine on a CI runner, whose checkout is thrown away after the deploy,
 * and destructive anywhere else — so require one or the other to be explicit.
 */
function assertDisposableCheckout() {
  if (process.env.CI || process.env.STRIP_EDGE_ALLOW_DIRTY === '1') return;
  console.error(
    'strip-edge-function: refusing to run — this rewrites source files in place,\n' +
      'stripping every type annotation and comment under:\n' +
      ROOTS.map((root) => `  ${root}`).join('\n') +
      '\n\nIt is meant to run on a disposable CI checkout immediately before\n' +
      '`supabase functions deploy`, never on a working tree you care about.\n' +
      'Set STRIP_EDGE_ALLOW_DIRTY=1 if you really do want to rewrite this tree\n' +
      '(commit or stash your work first — `git checkout -- .` is the way back).',
  );
  process.exit(1);
}

/**
 * The local modules the deployed function actually imports, statically or
 * through literal dynamic imports (the lazy routers). ROOTS also hold
 * frontend-only files under src/utils and src/shared that never ship; until
 * 2026-11-23 the guard counted them too (about 0.4 MB raw), which failed a
 * deploy whose real payload was under the guard. Package specifiers (npm:,
 * jsr:, node:, import-map names) are left external. Returns null when the
 * graph cannot be walked, and the guard then falls back to every file.
 */
async function importGraph() {
  try {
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
    return new Set(Object.keys(result.metafile.inputs).map((path) => resolve(path)));
  } catch (error) {
    console.warn(
      'strip-edge-function: could not walk the import graph, measuring every file instead: ' +
        (error instanceof Error ? error.message.split('\n')[0] : String(error)),
    );
    return null;
  } finally {
    await stop();
  }
}

/**
 * Recover indentation bytes only if esbuild prints the identical program
 * after a second parse. Indentation inside a template literal, for example,
 * is data: keep the original output for the whole module in that case.
 * Keep line numbers and import/export lines intact, including lazy imports.
 * The deploy CLI discovers modules by scanning the printed source (#582).
 */
function trimIndentation(code, options) {
  const candidate = code
    .split('\n')
    .map((line) => (/\b(?:import|export)\b/.test(line) ? line : line.trimStart()))
    .join('\n');
  if (candidate === code) return code;
  return transformSync(candidate, options).code === code ? candidate : code;
}

async function main() {
  // `--check`: measure and assert, write nothing. Safe on a working tree.
  const checkOnly = process.argv.includes('--check');
  if (!checkOnly) assertDisposableCheckout();
  const graph = await importGraph();

  const files = ROOTS.flatMap((root) => walk(root));
  if (files.length === 0) {
    console.error('strip-edge-function: no source files found — wrong working directory?');
    process.exit(1);
  }

  let before = 0;
  let after = 0;
  let shipped = 0;
  let shippedFiles = 0;
  let saved = 0;
  const failures = [];

  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    before += Buffer.byteLength(source);
    try {
      const options = {
        loader: extname(file) === '.tsx' ? 'tsx' : 'ts',
        format: 'esm',
        target: 'esnext',
        // Strip types and comments only. Identifiers and syntax are left alone
        // so a stack trace from production still names real functions.
        //
        // Preserve spacing within lines: `minifyWhitespace` was tried on
        // 2026-11-29 (#582) and broke the deploy. It prints `import"./x.ts"`
        // with no space, and the Supabase CLI finds the files to upload by
        // scanning source for import statements. It no longer recognised
        // them, uploaded only the two entry files, and the bundler answered
        // "Module not found .../console-override.ts". A local Deno boot of the
        // stripped tree passes, because Deno parses properly, so that check
        // cannot catch this. Anything that reshapes import statements has to
        // be proven against the CLI's own upload, not against Deno.
        minifyIdentifiers: false,
        minifySyntax: false,
        minifyWhitespace: false,
        legalComments: 'none',
        // Leave JSX exactly as written. esbuild's default would rewrite it to
        // `React.createElement(...)`, and there is no React in a Deno edge
        // function — the module would import fine and only die when the JSX
        // ran, so a boot smoke would not catch it. `preserve` keeps this
        // transform to what it claims: types and comments out, semantics
        // untouched. No edge-reachable file contains JSX today; this is here so
        // that if one ever does, it stays as valid as it was before stripping.
        jsx: 'preserve',
      };
      const printed = transformSync(source, options).code;
      const code = graph?.has(resolve(file)) ? trimIndentation(printed, options) : printed;
      if (!checkOnly) writeFileSync(file, code);
      after += Buffer.byteLength(code);
      if (!graph || graph.has(resolve(file))) {
        shipped += Buffer.byteLength(code);
        shippedFiles++;
        saved += Buffer.byteLength(printed) - Buffer.byteLength(code);
      }
    } catch (error) {
      failures.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (failures.length > 0) {
    console.error(`strip-edge-function: ${failures.length} file(s) failed to transform:`);
    for (const failure of failures.slice(0, 20)) console.error(`  ${failure}`);
    console.error('Refusing to deploy a partially transformed tree.');
    process.exit(1);
  }

  const beforeMb = before / 1024 / 1024;
  const afterMb = after / 1024 / 1024;
  console.log(
    `strip-edge-function: ${files.length} files, ` +
      `${beforeMb.toFixed(2)} MB -> ${afterMb.toFixed(2)} MB ` +
      `(${(100 - (after / before) * 100).toFixed(1)}% smaller)`,
  );
  const shippedMb = shipped / 1024 / 1024;
  console.log(
    `strip-edge-function: the function imports ${shippedFiles} of them, ` +
      `${shippedMb.toFixed(2)} MB after stripping` +
      (graph ? '' : ' (import graph unavailable: counting every file)'),
  );

  console.log(
    `strip-edge-function: ${saved} bytes of indentation removed, ` +
      `${MAX_PAYLOAD_MB * 1024 * 1024 - shipped} bytes remaining under the guard`,
  );

  if (shippedMb > MAX_PAYLOAD_MB) {
    console.error(
      `::error::Edge Function payload is ${shippedMb.toFixed(2)} MB after stripping, over the ` +
        `${MAX_PAYLOAD_MB} MB guard. Supabase rejects above ~5 MB of measured payload. ` +
        `Split the function (see supabase/config.toml) or remove code before adding more.`,
    );
    process.exit(1);
  }
}

await main();
