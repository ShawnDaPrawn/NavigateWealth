// @vitest-environment node
// esbuild refuses to run under jsdom, whose TextEncoder is not Node's.
/**
 * The agent-hub function stays small, and stays out of the main
 * function — the same two guards `wills-function-graph.test.ts` keeps for the
 * will builder, for the same reason (docs/STATUS.md, "Standing constraints").
 *
 * IF THIS FAILS: move what both functions need into a module of its own under
 * `src/supabase/functions/server` that imports no routes, and import that.
 *
 * Run: npx vitest run src/__tests__/agent-hub-function-graph.test.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const SERVER = 'src/supabase/functions/server';
const ENTRY = 'src/supabase/functions/agent-hub/index.ts';

/** The same ceiling as `wills`; the function is a small fraction of it today. */
const MAX_BYTES = 1024 * 1024;

async function agentHubGraph(): Promise<string[]> {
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

describe('the agent-hub function', () => {
  it('imports the MCP server and no part of the main app', async () => {
    const graph = await agentHubGraph();

    expect(graph).toContain(`${SERVER}/password-vault-mcp.ts`);
    expect(graph).toContain(`${SERVER}/vault-connections.ts`);

    const fromServer = graph
      .filter((file) => file.startsWith(`${SERVER}/`))
      .map((file) => file.slice(SERVER.length + 1));
    expect(
      fromServer.filter(
        (file) =>
          /^(create-app|index|lazy-router|mount-[a-z]+)\.tsx?$/.test(file) ||
          /-routes\.tsx?$/.test(file),
      ),
      'the agent-hub function must not import the main app, its mounts or its routes',
    ).toEqual([]);
  });

  it('is a fraction of the size the main function is held to', async () => {
    const bytes = (await agentHubGraph()).reduce((total, file) => total + statSync(file).size, 0);
    expect(bytes, `the agent-hub function's source is ${bytes} bytes`).toBeLessThan(MAX_BYTES);
  });
});

describe('the main function', () => {
  it('imports nothing from the agent-hub function', () => {
    const importsAgentHub = /from\s+'[^']*(?:functions\/agent-hub|\.\.\/agent-hub)\//;
    const offenders = sourceFiles(SERVER)
      .filter((file) => importsAgentHub.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SERVER, file));

    expect(offenders).toEqual([]);
  });

  it('passes agents on to it rather than carrying a second copy of the MCP server', () => {
    const loadsServer = sourceFiles(SERVER)
      .filter((file) => /['"][^'"]*\/password-vault-mcp\.ts['"]/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SERVER, file));
    expect(loadsServer).toEqual([]);
    expect(readFileSync(join(SERVER, 'mount-core.ts'), 'utf8')).toContain('./agent-hub-forward.ts');
  });
});
