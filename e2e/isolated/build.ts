import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { PROJECT, SDK } from './origins';

// A private build per run. Do not reuse a deployed bundle, its environment or
// a developer's running server. Only Vite runs here, never the SEO fetch steps.
export default async function buildApp() {
  const outDir = await mkdtemp(join(tmpdir(), 'nw-isolated-'));
  const cleanup = () => rm(outDir, { recursive: true, force: true });
  const original = process.env;
  try {
    process.env = Object.fromEntries(
      Object.entries(original).filter(([key]) => !key.startsWith('VITE_')),
    );
    Object.assign(process.env, {
      VITE_SUPABASE_PROJECT_ID: PROJECT,
      VITE_SUPABASE_URL: SDK,
      VITE_SUPABASE_ANON_KEY: 'local-test-placeholder',
    });
    await build({
      envFile: false,
      logLevel: 'error',
      build: {
        outDir,
        sourcemap: false,
        rollupOptions: { input: ['index.html', 'e2e/isolated/studio.html'] },
      },
    });
  } catch (error) {
    await cleanup();
    throw error;
  } finally {
    process.env = original;
  }
  process.env.NW_ISOLATED_APP = outDir;
  return cleanup;
}
