import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react-swc';
import path from 'path';

/**
 * Vitest configuration (Phase 1 / Phase 4 — Guidelines §15).
 *
 * - Uses jsdom for React component testing.
 * - Coverage uses v8; thresholds start moderate (Phase 1) and tighten in
 *   Phase 4 once the suite is fleshed out. CI fails the build if coverage
 *   drops below the configured floor (see .github/workflows/quality-check.yml).
 */
// Individual thresholds prevent gains elsewhere from hiding regressions in
// consent and client access. These files also count towards the global floor.
const workflowCoverage = { lines: 70 };
const criticalCoverage = { lines: 85, statements: 80, functions: 80, branches: 65 };

const hookTests = 'src/**/use[A-Z]*.{test,spec}.ts';

// CI runs the suite in parts (`--shard`). One part covers only its share, so the limits
// are held when the parts are put together (`--merge-reports`).
const isPart = process.argv.some((argument) => argument.startsWith('--shard'));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      // figma:asset/... imports are design-tool build-plugin URLs that Vite
      // resolves in production but cannot transform in the Node/Vitest environment.
      // Stub them out to an empty string so test files can import modules that
      // transitively depend on provider-logos.ts without a transform error.
      {
        find: /^figma:asset\/.+$/,
        replacement: path.resolve(__dirname, './src/test/__mocks__/figma-asset-stub.ts'),
      },
      // Deno edge-function specifiers, rewritten so Vitest (Node) can resolve
      // them; edge test files `vi.mock(...)` these so no real network calls run.
      { find: 'pdf-lib@1.17.1', replacement: 'pdf-lib' },
      { find: 'npm:pdf-lib@1.17.1', replacement: 'pdf-lib' },
      // Keep the unversioned form AFTER the pinned one: Vite matches string
      // aliases by prefix in array order, so 'npm:pdf-lib' listed first would
      // swallow 'npm:pdf-lib@1.17.1' and rewrite it to 'pdf-lib@1.17.1'.
      { find: 'npm:pdf-lib', replacement: 'pdf-lib' },
      { find: 'npm:@pdf-lib/fontkit@1.1.1', replacement: '@pdf-lib/fontkit' },
      { find: 'npm:docx', replacement: 'docx' },
      { find: 'npm:jspdf-autotable', replacement: 'jspdf-autotable' },
      { find: 'npm:jspdf', replacement: 'jspdf' },
      // Pinned before unversioned, for the same prefix-order reason as pdf-lib.
      { find: 'npm:zod@4.6.7', replacement: 'zod' },
      { find: 'npm:zod', replacement: 'zod' },
      { find: 'npm:hono', replacement: 'hono' },
      { find: 'npm:@anthropic-ai/sdk@1.20.0', replacement: '@anthropic-ai/sdk' },
      { find: 'npm:hono/cors', replacement: 'hono/cors' },
      { find: 'npm:@e965/xlsx@0.20.3', replacement: 'xlsx' },
      { find: 'npm:@zip.js/zip.js', replacement: '@zip.js/zip.js' },
      { find: 'jsr:@std/encoding/base64', replacement: '@jsr/std__encoding/base64' },
      { find: 'node-forge@1.5.0', replacement: 'node-forge' },
      { find: 'npm:node-forge@1.5.0', replacement: 'node-forge' },
      // The e-signature signing stack. Without these the four modules that use
      // them fail to transform, and Vitest's coverage provider then drops them
      // from the report entirely rather than counting them as uncovered — which
      // silently shrinks the denominator the backend ratchet floors against.
      { find: 'npm:@signpdf/signpdf', replacement: '@signpdf/signpdf' },
      { find: 'npm:@signpdf/signer-p12', replacement: '@signpdf/signer-p12' },
      {
        find: 'npm:@signpdf/placeholder-pdf-lib',
        replacement: '@signpdf/placeholder-pdf-lib',
      },
      {
        find: 'npm:pdfjs-dist@4.8.69/legacy/build/pdf.mjs',
        replacement: 'pdfjs-dist/legacy/build/pdf.mjs',
      },
      // The Edge SDK uses JSR in Deno. Vitest uses npm and server tests
      // mock the local supabase-sdk module. Exercise the real pin in Deno CI.
      { find: /^jsr:@supabase\/supabase-js@\d+\.\d+\.\d+$/, replacement: '@supabase/supabase-js' },
      { find: '@', replacement: path.resolve(__dirname, './src') },
    ],
  },
  test: {
    // A page takes up to a second to set up, for every file again. So only the tests of
    // components (`.test.tsx`) and of hooks (`useSomething.test.ts`) get one. Any other
    // `.test.ts` runs in plain Node, as the server's own code does; one that needs a page
    // says so in its first line: `// @vitest-environment jsdom`.
    projects: [
      {
        extends: true,
        test: {
          name: 'page',
          environment: 'jsdom',
          include: ['src/**/*.{test,spec}.tsx', hookTests],
        },
      },
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.{test,spec}.ts'],
          exclude: [hookTests],
        },
      },
    ],
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // The live site defaults to the Navigator design (src/site/design.ts). The
    // page tests outside src/site cover the legacy design, which stays the
    // rollback path, so the suite runs with the switch on 'legacy'. The
    // Navigator page tests in src/site/__tests__ mock the switch to 'navigator'.
    env: { VITE_SITE_DESIGN: 'legacy' },
    css: false,
    // The server's log lines are printed for a failing test only.
    silent: 'passed-only',
    // v8 coverage instrumentation makes the suite run ~2-3x slower, which pushes
    // a few dialog/interaction tests past the 5s Vitest default and flakes the
    // CI gate (which runs `--coverage`). 15s gives realistic headroom under
    // instrumentation without masking a genuine hang (passing tests are
    // unaffected; only a real hang waits longer before failing).
    testTimeout: 15000,
    // Note: we deliberately do NOT exclude `src/supabase/functions/**`
    // here. Edge-function source files use Deno-only imports
    // (`npm:`/`jsr:`/`Deno.*`) that can't run in Node, but the only files
    // matched by the `include` globs are `*.test.ts` / `*.spec.ts` test
    // files, which mock those imports and run cleanly in Vitest.
    exclude: [
      'node_modules',
      'dist',
      'scripts/**',
      // P8.9 — Playwright specs run via `npm run test:e2e`, not Vitest.
      'e2e/**',
    ],
    coverage: {
      provider: 'v8',
      reportOnFailure: true,
      reporter: ['text', 'html', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/**/*.spec.{ts,tsx}',
        'src/**/*.stories.{ts,tsx}',
        'src/test/**',
        'src/assets/**',
        'src/supabase/functions/**',
      ],
      // Global floors leave about a point of headroom for normal variation.
      // The file inventory also fails CI if any executable module loses all coverage.
      thresholds: {
        'src/components/auth/AuthContext.tsx': criticalCoverage,
        'src/components/auth/RouteGuards.tsx': criticalCoverage,
        'src/components/portal/FirstLoginTermsGate.tsx': criticalCoverage,
        'src/components/portal/PortalQuoteFlowModal.tsx': criticalCoverage,
        'src/components/admin/modules/client-management/components/SecurityTab.tsx':
          criticalCoverage,
        // Guard each workflow individually, including the client and staff versions.
        'src/components/admin/modules/advice-engine/components/roa-contract-editors/ConversationEditor.tsx':
          workflowCoverage,
        'src/components/admin/modules/client-management/components/clientProfile/ClientProfileContactCard.tsx':
          workflowCoverage,
        'src/components/admin/modules/client-management/components/ComplianceTab.tsx':
          workflowCoverage,
        'src/components/admin/modules/estate-planning-fna/components/will-steps/StepPersonalDetails.tsx':
          workflowCoverage,
        'src/components/admin/modules/estate-planning-fna/components/willPdf/WillSections.tsx':
          workflowCoverage,
        'src/components/admin/modules/newsletter/hooks/useNewsletterStudio.ts': workflowCoverage,
        'src/components/admin/modules/publications/editor/EditorToolbar.tsx': workflowCoverage,
        'src/components/admin/modules/resources/builder/PropertiesPanel.tsx': workflowCoverage,
        'src/components/admin/modules/resources/components/renderBlockBasics.tsx': workflowCoverage,
        'src/components/admin/modules/resources/components/renderBlockStructured.tsx':
          workflowCoverage,
        'src/components/admin/profile-sections/AddressSection.tsx': workflowCoverage,
        'src/components/admin/profile-sections/BankingSection.tsx': workflowCoverage,
        'src/components/admin/profile-sections/EmploymentSection.tsx': workflowCoverage,
        'src/components/admin/profile-sections/HealthSection.tsx': workflowCoverage,
        'src/components/pages/MyAdviserPage.tsx': workflowCoverage,
        'src/components/pages/profile/sections/AddressSection.tsx': workflowCoverage,
        'src/components/pages/profile/sections/BankingSection.tsx': workflowCoverage,
        'src/components/pages/profile/sections/ContactDetailsSection.tsx': workflowCoverage,
        'src/components/pages/profile/sections/PersonalInfoSection.tsx': workflowCoverage,
        'src/hooks/useProofOfResidenceUpload.ts': workflowCoverage,
        'src/components/pages/profile/hooks/useProfileManager.ts': workflowCoverage,
        'src/components/admin/modules/client-management/hooks/useClientProfile.ts':
          workflowCoverage,
        lines: 87.3,
        functions: 82.7,
        branches: 80.2,
        statements: 86.2,
      },
      ...(isPart && { thresholds: undefined }),
    },
  },
});
