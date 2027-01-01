/**
 * Contract for the blocking post-deploy smoke (roadmap §8.1 / A8).
 *
 * The runner is a Node .mjs so the deploy workflow can invoke it without
 * `npm ci`. Vite's React plugin cannot transform that file, so this suite
 * drives it through a Node subprocess — the same runtime CI uses.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../../..');
const scriptPath = resolve(repoRoot, 'scripts/ops/post-deploy-smoke.mjs');
const scriptHref = pathToFileURL(scriptPath).href;
const workflowPath = resolve(repoRoot, '.github/workflows/deploy-supabase-function.yml');

type Probe = {
  name: string;
  path: string;
  expectedStatus: number;
  json?: Record<string, string | boolean>;
  auth: 'none' | 'anon';
  surface: 'public' | 'gated';
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
};

function callSmoke(expression: string): unknown {
  const source = `
    import * as smoke from ${JSON.stringify(scriptHref)};
    const result = await (${expression});
    process.stdout.write(JSON.stringify(result));
  `;
  const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', source], {
    encoding: 'utf8',
    cwd: repoRoot,
    timeout: 15_000,
  });
  return JSON.parse(stdout) as unknown;
}

describe('post-deploy smoke probes', () => {
  const probes = callSmoke('smoke.PROBES') as Probe[];

  it('covers liveness, readiness, and at least three unauthenticated gated routes', () => {
    const healthy = probes.filter((probe) => probe.expectedStatus === 200);
    const gatedUnauth = probes.filter(
      (probe) => probe.expectedStatus === 401 && probe.auth === 'none',
    );
    // Was a hardcoded ['/health','/health/ready'] list, which meant every
    // legitimate addition to the public surface failed this test and invited
    // someone to "fix" it by loosening the assertion. The invariant it actually
    // protects is the one below: a GATED route must never be probed for 200.
    expect(healthy.map((probe) => probe.path)).toEqual(
      expect.arrayContaining(['/health', '/health/ready']),
    );
    expect(gatedUnauth.length).toBeGreaterThanOrEqual(3);
    const gatedPaths = gatedUnauth.map((probe) => probe.path).join(' ');
    expect(gatedPaths).toContain('/kv-store/');
    expect(gatedPaths).toContain('/documents/');
    expect(gatedPaths).toContain('/profile/');
  });

  it('never expects 200 from a gated route, and never 401 from a public one', () => {
    // This is the assertion that stops the gate going vacuous. A probe table can
    // be neutered two ways: relax a gated route to expect 200 (the auth
    // regression it exists to catch then passes), or mark a public route as
    // gated (the §7.3 verify_jwt flip then "passes" while signup is broken for
    // every new customer). Both are structural, so both are checked here rather
    // than left to review.
    for (const probe of probes) {
      if (probe.surface === 'gated') {
        expect(probe.expectedStatus, `gated probe "${probe.name}" must not expect 200`).not.toBe(
          200,
        );
        expect(probe.expectedStatus, `gated probe "${probe.name}" must reject`).toBe(401);
      } else {
        expect(probe.surface, `probe "${probe.name}" must declare a surface`).toBe('public');
        expect(
          probe.expectedStatus,
          `public probe "${probe.name}" must not expect 401 — it is meant to be reachable`,
        ).not.toBe(401);
      }
    }
  });

  it("matches validateBody's real 400 envelope, read from the server source", () => {
    // The signup probe asserts a body shape produced by `rejection()` in
    // src/supabase/functions/server/validate.ts. Those two files have no import
    // relationship, so nothing stopped them drifting — and they DID drift: the
    // first version of this probe asserted `code: 'VALIDATION_ERROR'`, a field
    // that envelope has never had. Because this smoke is the BLOCKING gate on
    // every Edge Function deploy, that would have marked healthy deploys failed
    // after the revision was already live.
    //
    // Reading the server source here is deliberate. Asserting the literal
    // string in both places would agree with itself forever.
    const validateSrc = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/server/validate.ts'),
      'utf8',
    );
    const envelope = validateSrc.match(/return c\.json\(\{\s*error:\s*'([^']+)'/);
    expect(envelope, 'could not find the validation rejection envelope').not.toBeNull();

    const signup = probes.find((p) => p.path === '/auth-signup/signup');
    expect(signup, 'signup probe missing').toBeDefined();
    expect(signup!.json).toBeDefined();
    expect(Object.keys(signup!.json!)).toEqual(['error']);
    expect(signup!.json!.error).toBe(envelope![1]);
  });

  it('covers the two public routes the verify_jwt flip would break first', () => {
    // Roadmap §7.2/§7.3. Signup is the canonical trap: the SPA posts to it
    // before any JWT exists, so a flip that forgets it breaks account creation
    // outright while every health check stays green.
    const publicPaths = probes.filter((p) => p.surface === 'public').map((p) => p.path);
    expect(publicPaths).toContain('/auth-signup/signup');
    expect(publicPaths.some((p) => p.includes('contact-form'))).toBe(true);
  });

  it('proves the public anon key is still rejected as a user credential', () => {
    const anon = probes.filter((probe) => probe.auth === 'anon');
    expect(anon).toHaveLength(1);
    expect(anon[0].expectedStatus).toBe(401);
    expect(anon[0].json?.code).toBe('AUTH_INVALID');
  });

  it('never expects 200 on a gated path (that would certify an IDOR as healthy)', () => {
    // Keyed on the probe's declared `surface`, not on a path prefix. The old
    // form ("anything not under /health must expect 401") could not express a
    // public route outside /health, so adding the signup and lead-gen probes
    // that §7.3 requires would have forced someone to weaken this instead.
    for (const probe of probes) {
      if (probe.surface !== 'gated') continue;
      expect(probe.expectedStatus, probe.name).toBe(401);
    }
  });
});

describe('the wills function probes', () => {
  const probes = callSmoke('smoke.WILLS_PROBES') as Probe[];

  it('asks whether it booted and whether its route refuses a caller with no session', () => {
    expect(probes.filter((probe) => probe.surface === 'public').map((probe) => probe.path)).toEqual(
      ['/health', '/verify', '/status'],
    );
    const gated = probes.filter((probe) => probe.surface === 'gated');
    expect(gated.length).toBeGreaterThanOrEqual(2);
    for (const probe of gated) expect(probe.expectedStatus, probe.name).toBe(401);
    expect(gated.map((probe) => probe.json?.code).sort()).toEqual([
      'AUTH_INVALID',
      'AUTH_REQUIRED',
    ]);
  });

  it('expects what the function answers, read from its source', () => {
    // The probe and the app have no import relationship, and this check blocks
    // the deploy job: a probe that expects a field the app never sends would
    // mark every healthy deploy failed. The health route is built by the
    // shared function shell, with the service name the app passes it.
    const app = readFileSync(resolve(repoRoot, 'src/supabase/functions/wills/app.ts'), 'utf8');
    const shell = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/server/function-shell.ts'),
      'utf8',
    );
    const health = probes.find((probe) => probe.path === '/health');

    expect(app).toContain('createFunctionShell(');
    expect(app).toContain("WILLS_PREFIX = '/wills'");
    expect(app).toContain(`service: '${health!.json!.service}'`);
    expect(shell).toContain('app.get(`${options.prefix}/health`');
    expect(shell).toContain(`status: '${health!.json!.status}'`);
    expect(shell).toContain('service: options.service');
    expect(callSmoke('smoke.WILLS_BASE')).toMatch(/\/functions\/v1\/wills$/);
  });

  it('expects what the public check of a will answers an empty request, read from its source', () => {
    const route = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/wills/verify-route.ts'),
      'utf8',
    );
    const verify = probes.find((probe) => probe.path === '/verify');

    expect(verify).toMatchObject({ method: 'POST', body: {}, expectedStatus: 400, auth: 'none' });
    expect(route).toContain("app.post('/wills/verify'");
    expect(route).toContain(`refuse(c, '${verify!.json!.code}'`);
    expect(route).toContain('c.json({ error, code }, 400)');
  });

  it('expects the status to answer a caller with no session, whatever the setting is', () => {
    const app = readFileSync(resolve(repoRoot, 'src/supabase/functions/wills/app.ts'), 'utf8');
    const route = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/wills/setting-route.ts'),
      'utf8',
    );
    const status = probes.find((probe) => probe.path === '/status');

    // No expected body: on and off are both a healthy answer.
    expect(status).toMatchObject({ expectedStatus: 200, auth: 'none' });
    expect(status!.json).toBeUndefined();
    expect(status!.method ?? 'GET').toBe('GET');
    expect(route).toContain("app.get('/wills/status'");
    // Registered above the sign-in check, or the probe would get a 401.
    expect(app.indexOf('registerStatusRoute(app')).toBeGreaterThan(-1);
    expect(app.indexOf('registerStatusRoute(app')).toBeLessThan(
      app.indexOf("app.use('/wills/*', guard)"),
    );
  });

  it('is chosen by --function wills, and the main function stays the default', () => {
    expect(callSmoke("smoke.functionFromArgs(['--function', 'wills'])")).toBe('wills');
    expect(callSmoke('smoke.functionFromArgs([])')).toBe('make-server-91ed8379');
    expect(() => callSmoke("smoke.functionFromArgs(['--function', 'willz'])")).toThrow();
    expect(callSmoke('smoke.FUNCTIONS.wills.probes.length')).toBe(probes.length);
  });
});

describe('the notifications function probes', () => {
  const probes = callSmoke('smoke.NOTIFICATIONS_PROBES') as Probe[];

  it('asks whether it booted and whether its routes refuse a caller with no session', () => {
    expect(probes.filter((probe) => probe.surface === 'public').map((probe) => probe.path)).toEqual(
      ['/health'],
    );
    const gated = probes.filter((probe) => probe.surface === 'gated');
    expect(gated.length).toBeGreaterThanOrEqual(2);
    for (const probe of gated) expect(probe.expectedStatus, probe.name).toBe(401);
    expect(gated.map((probe) => probe.json?.code).sort()).toEqual([
      'AUTH_INVALID',
      'AUTH_REQUIRED',
      'CRON_AUTH_REQUIRED',
    ]);
  });

  it('expects what the function answers, read from its source', () => {
    const app = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/notifications/app.ts'),
      'utf8',
    );
    const routes = ['device-routes.ts', 'dispatch-route.ts']
      .map((file) =>
        readFileSync(resolve(repoRoot, 'src/supabase/functions/notifications', file), 'utf8'),
      )
      .join('\n');
    const health = probes.find((probe) => probe.path === '/health');

    expect(app).toContain('createFunctionShell(');
    expect(app).toContain("NOTIFICATIONS_PREFIX = '/notifications'");
    expect(app).toContain(`service: '${health!.json!.service}'`);
    for (const probe of probes.filter((p) => p.surface === 'gated')) {
      expect(routes, probe.name).toContain(`'/notifications${probe.path}'`);
    }
    expect(callSmoke('smoke.NOTIFICATIONS_BASE')).toMatch(/\/functions\/v1\/notifications$/);
  });

  it('is chosen by --function notifications', () => {
    expect(callSmoke("smoke.functionFromArgs(['--function', 'notifications'])")).toBe(
      'notifications',
    );
    expect(callSmoke('smoke.FUNCTIONS.notifications.probes.length')).toBe(probes.length);
  });
});

describe('the funds function probes', () => {
  const probes = callSmoke('smoke.FUNDS_PROBES') as Probe[];

  it('asks whether it booted and whether its routes refuse a caller with no session', () => {
    expect(probes.filter((probe) => probe.surface === 'public').map((probe) => probe.path)).toEqual(
      ['/health'],
    );
    const gated = probes.filter((probe) => probe.surface === 'gated');
    for (const probe of gated) expect(probe.expectedStatus, probe.name).toBe(401);
    expect(gated.map((probe) => probe.json?.code).sort()).toEqual([
      'AUTH_INVALID',
      'AUTH_REQUIRED',
    ]);
  });

  it('expects what the function answers, read from its source', () => {
    const app = readFileSync(resolve(repoRoot, 'src/supabase/functions/funds/app.ts'), 'utf8');
    const routes = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/funds/library-routes.ts'),
      'utf8',
    );
    const health = probes.find((probe) => probe.path === '/health');

    expect(app).toContain('createFunctionShell(');
    expect(app).toContain("FUNDS_PREFIX = '/funds'");
    expect(app).toContain(`service: '${health!.json!.service}'`);
    for (const probe of probes.filter((p) => p.surface === 'gated')) {
      expect(routes, probe.name).toContain(`'/funds${probe.path}'`);
    }
    expect(callSmoke('smoke.FUNDS_BASE')).toMatch(/\/functions\/v1\/funds$/);
  });

  it('is chosen by --function funds', () => {
    expect(callSmoke("smoke.functionFromArgs(['--function', 'funds'])")).toBe('funds');
    expect(callSmoke('smoke.FUNCTIONS.funds.probes.length')).toBe(probes.length);
  });
});

describe('the calculators function probes', () => {
  const probes = callSmoke('smoke.CALCULATORS_PROBES') as Probe[];

  it('asks whether it booted, and refuses a report request with nothing in it', () => {
    expect(probes.map((probe) => [probe.path, probe.expectedStatus])).toEqual([
      ['/health', 200],
      ['/report', 400],
    ]);
    expect(probes.every((probe) => probe.surface === 'public')).toBe(true);
  });

  it('expects what the function answers, read from its source', () => {
    const app = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/calculators/app.ts'),
      'utf8',
    );
    const route = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/calculators/report-route.ts'),
      'utf8',
    );
    expect(app).toContain("CALCULATORS_PREFIX = '/calculators'");
    expect(app).toContain("service: 'calculators'");
    expect(route).toContain("'/calculators/report'");
    expect(route).toContain("'VALIDATION_FAILED'");
    expect(callSmoke('smoke.CALCULATORS_BASE')).toMatch(/\/functions\/v1\/calculators$/);
    expect(callSmoke("smoke.functionFromArgs(['--function', 'calculators'])")).toBe('calculators');
  });
});

describe('the reports function probes', () => {
  const probes = callSmoke('smoke.REPORTS_PROBES') as Probe[];

  it('asks whether it booted and whether the policy summary refuses a caller with no session', () => {
    expect(probes.filter((probe) => probe.surface === 'public').map((probe) => probe.path)).toEqual(
      ['/health'],
    );
    const gated = probes.filter((probe) => probe.surface === 'gated');
    for (const probe of gated) expect(probe.expectedStatus, probe.name).toBe(401);
    expect(gated.map((probe) => probe.json?.code).sort()).toEqual([
      'AUTH_INVALID',
      'AUTH_REQUIRED',
      'AUTH_REQUIRED',
    ]);
    expect(gated.map((probe) => probe.path)).toContain('/proceeds/smoke-probe');
  });

  it('expects what the function answers, read from its source', () => {
    const app = readFileSync(resolve(repoRoot, 'src/supabase/functions/reports/app.ts'), 'utf8');
    expect(app).toContain('`${REPORTS_PREFIX}/proceeds/:clientId`');
    expect(app).toContain("REPORTS_PREFIX = '/reports'");
    expect(app).toContain("service: 'reports'");
    expect(app).toContain('`${REPORTS_PREFIX}/policy-summary/:clientId`');
    expect(callSmoke('smoke.REPORTS_BASE')).toMatch(/\/functions\/v1\/reports$/);
    expect(callSmoke("smoke.functionFromArgs(['--function', 'reports'])")).toBe('reports');
    expect(callSmoke('smoke.FUNCTIONS.reports.probes.length')).toBe(probes.length);
  });
});

describe('the advice-records function probes', () => {
  const probes = callSmoke('smoke.ADVICE_RECORDS_PROBES') as Probe[];

  it('asks whether it booted and whether the records refuse a caller with no session', () => {
    expect(probes.filter((probe) => probe.surface === 'public').map((probe) => probe.path)).toEqual(
      ['/health'],
    );
    const gated = probes.filter((probe) => probe.surface === 'gated');
    for (const probe of gated) expect(probe.expectedStatus, probe.name).toBe(401);
    expect(gated.map((probe) => probe.json?.code).sort()).toEqual([
      'AUTH_INVALID',
      'AUTH_REQUIRED',
    ]);
  });

  it('expects what the function answers, read from its source', () => {
    const app = readFileSync(
      resolve(repoRoot, 'src/supabase/functions/advice-records/app.ts'),
      'utf8',
    );
    expect(app).toContain("ADVICE_RECORDS_PREFIX = '/advice-records'");
    expect(app).toContain("service: 'advice-records'");
    expect(app).toContain('app.get(ADVICE_RECORDS_PREFIX,');
    expect(app).toContain('`${ADVICE_RECORDS_PREFIX}/:id/pdf`');
    expect(callSmoke('smoke.ADVICE_RECORDS_BASE')).toMatch(/\/functions\/v1\/advice-records$/);
    expect(callSmoke("smoke.functionFromArgs(['--function', 'advice-records'])")).toBe(
      'advice-records',
    );
    expect(callSmoke("smoke.FUNCTIONS['advice-records'].probes.length")).toBe(probes.length);
  });
});

describe('evaluateProbe', () => {
  it('accepts a matching 401 envelope', () => {
    expect(
      callSmoke(
        `smoke.evaluateProbe({ expectedStatus: 401, json: { code: 'AUTH_REQUIRED' } }, { status: 401, body: { code: 'AUTH_REQUIRED' } })`,
      ),
    ).toEqual([]);
  });

  it('rejects a 500 dressed as a gated-route success', () => {
    const failures = callSmoke(
      `smoke.evaluateProbe({ expectedStatus: 401, json: { code: 'AUTH_REQUIRED' } }, { status: 500, body: { code: 'AUTH_REQUIRED' } })`,
    ) as string[];
    expect(failures.some((failure) => failure.includes('status 500'))).toBe(true);
  });

  it('rejects a 200 on a gated probe even with the expected code', () => {
    const failures = callSmoke(
      `smoke.evaluateProbe({ expectedStatus: 401, json: { code: 'AUTH_REQUIRED' } }, { status: 200, body: { code: 'AUTH_REQUIRED' } })`,
    ) as string[];
    expect(failures.some((failure) => failure.includes('status 200'))).toBe(true);
  });

  it('rejects a healthy probe whose body lost its status', () => {
    const failures = callSmoke(
      `smoke.evaluateProbe({ expectedStatus: 200, json: { status: 'healthy' } }, { status: 200, body: { status: 'unready' } })`,
    ) as string[];
    expect(failures.join(' ')).toContain('unready');
  });

  it('rejects a non-JSON body when a JSON field is required', () => {
    const failures = callSmoke(
      `smoke.evaluateProbe({ expectedStatus: 401, json: { code: 'AUTH_REQUIRED' } }, { status: 401, body: 'Unauthorized' })`,
    ) as string[];
    expect(failures.join(' ')).toContain('not a JSON object');
  });
});

describe('retry policy', () => {
  it('retries isolate-boot failures, never 401', () => {
    expect(callSmoke('smoke.isRetryableStatus(502)')).toBe(true);
    expect(callSmoke('smoke.isRetryableStatus(503)')).toBe(true);
    expect(callSmoke('smoke.isRetryableStatus(504)')).toBe(true);
    expect(callSmoke('smoke.isRetryableStatus(401)')).toBe(false);
    expect(callSmoke('smoke.isRetryableStatus(200)')).toBe(false);
    expect(callSmoke('smoke.isRetryableStatus(500)')).toBe(false);
  });

  it('keeps the request timeout armed while the response body is read', () => {
    const started = Date.now();
    expect(() =>
      callSmoke(`
        smoke.fetchWithRetry(
          'https://example.test/health',
          {},
          {
            timeoutMs: 80,
            retries: 0,
            fetchImpl: async () => ({
              status: 200,
              headers: { get: () => null },
              text: () => new Promise(() => {}),
            }),
          },
        )
      `),
    ).toThrow(/abort/i);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe('deploy workflow wires the smoke as blocking', () => {
  const workflow = readFileSync(workflowPath, 'utf8');

  it('runs post-deploy-smoke.mjs after the function deploy', () => {
    expect(workflow).toContain('scripts/ops/post-deploy-smoke.mjs');
    expect(workflow).toMatch(/Deploy make-server-91ed8379[\s\S]*post-deploy-smoke\.mjs/);
  });

  it('does not continue-on-error the blocking smoke', () => {
    const blockingStep = workflow
      .split('Blocking post-deploy smoke')[1]
      ?.split('Post-deploy form prefill')[0];
    expect(blockingStep, 'blocking step missing').toBeTruthy();
    expect(blockingStep).not.toContain('continue-on-error');
  });

  it('deploys and checks the wills function after the main one, and blocks on it', () => {
    expect(workflow).toMatch(
      /Blocking post-deploy smoke[\s\S]*Deploy wills[\s\S]*post-deploy-smoke\.mjs --function wills/,
    );
    const willsSteps = workflow
      .split('- name: Deploy wills')[1]
      ?.split('Post-deploy form prefill')[0];
    expect(willsSteps, 'wills steps missing').toBeTruthy();
    expect(willsSteps).not.toContain('continue-on-error');
    // A rollback to a revision from before the function existed skips it.
    expect(willsSteps!.match(/if \[ ! -f supabase\/functions\/wills\/index\.ts \]/g)).toHaveLength(
      2,
    );
    // A change to the shared will code alone redeploys.
    expect(workflow).toContain("- 'src/shared/**'");
  });

  it('deploys the operating manual and checks public health and protected reads and writes', () => {
    expect(workflow).toMatch(
      /functions deploy operating-manual[\s\S]*post-deploy-smoke\.mjs --function operating-manual/,
    );
    const probes = callSmoke(
      "smoke.FUNCTIONS[smoke.functionFromArgs(['--function', 'operating-manual'])].probes",
    ) as Probe[];
    expect(probes.map((p) => [p.path, p.method ?? 'GET', p.auth, p.expectedStatus])).toEqual([
      ['/health', 'GET', 'none', 200],
      ['/skills', 'GET', 'none', 401],
      ['/skills', 'POST', 'anon', 401],
    ]);
  });

  it('rolls back by dispatching a revision SHA, not --ref <sha>', () => {
    expect(workflow).toContain('github.event.inputs.revision || github.sha');
    expect(workflow).toContain('-f revision=<last-green-sha>');
    expect(workflow).not.toMatch(/workflow run deploy-supabase-function\.yml --ref <[^>]*sha/);
  });
});

describe('the agent-hub function probes', () => {
  const probes = callSmoke('smoke.AGENT_HUB_PROBES') as Probe[];
  const address = `${callSmoke('smoke.AGENT_HUB_BASE') as string}/mcp`;
  const source = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8');

  it('asks whether it booted, where an agent signs in, and what it refuses', () => {
    expect(probes.map((probe) => [probe.path, probe.expectedStatus, probe.auth])).toEqual([
      ['/health', 200, 'none'],
      ['/mcp/.well-known/oauth-protected-resource', 200, 'none'],
      ['/mcp', 401, 'none'],
      ['/mcp', 401, 'anon'],
      ['/files/' + 'A'.repeat(43), 404, 'none'],
    ]);
    expect(probes[1].json?.resource).toBe(address);
    // `saved` tells this refusal from the shell's own 404 for a route that is not there.
    expect(probes[4]).toMatchObject({ method: 'PUT', json: { saved: false } });
  });

  it('expects what the function answers, read from its source', () => {
    const app = source('src/supabase/functions/agent-hub/app.ts');
    expect(app).toContain("AGENT_HUB_PREFIX = '/agent-hub'");
    expect(app).toContain("service: 'agent-hub'");
    const server = source('src/supabase/functions/server/password-vault-mcp.ts');
    expect(server).toContain("HUB_MCP_PATH = '/agent-hub/mcp'");
    expect(server).toContain(`'${probes[2].json!.error}'`);
    const files = source('src/supabase/functions/server/vault-task-files.ts');
    expect(files).toContain("HUB_FILES_PATH = '/agent-hub/files'");
    expect(files).toContain("uploads.put('/:token{[A-Za-z0-9_-]{43}}'");
    expect(callSmoke("smoke.functionFromArgs(['--function', 'agent-hub'])")).toBe('agent-hub');
    expect(callSmoke("smoke.FUNCTIONS['agent-hub'].probes.length")).toBe(probes.length);
  });

  it('checks the address the server signs agents in for and the Agent Hub shows', () => {
    expect(source('src/supabase/functions/server/vault-connections.ts')).toContain(
      `hubResourceUrl = '${address}'`,
    );
    expect(source('src/components/admin/modules/password-manager/AgentsTab.tsx')).toContain(
      `'${address}'`,
    );
  });
});
