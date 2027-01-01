#!/usr/bin/env node
/**
 * Blocking post-deploy smoke for make-server-91ed8379 (roadmap §8.1 / A8).
 *
 * Hits the live Edge Function after `supabase functions deploy` and fails the
 * GitHub job if health is not 200 or the gated routes are not 401. No secrets
 * required — that is the point. The credentialed form-prefill smoke stays
 * advisory; this one is the deploy gate.
 *
 * Rollback (this runs AFTER deploy, so a red smoke means a bad revision is
 * already live):
 *   1. gh run list --workflow=deploy-supabase-function.yml
 *   2. gh workflow run deploy-supabase-function.yml -f revision=<last-green-sha>
 *      (`--ref` is a branch/tag, not a SHA. The workflow input checks out the
 *      green commit while still using the workflow file on main.)
 *      or revert the merge on main (this workflow then redeploys).
 *   Do not "fix forward" on a 200/401 inversion — that is an auth regression.
 *
 * Reading a red readiness probe (added 2026-08-24 with A18): `/health/ready`
 * now reports two checks, and the 503 body says which failed.
 *   - `checks.kv: 'fail'`     — the KV store is unreachable from the isolate.
 *   - `checks.mounts: 'fail'` — a route family threw while registering, and
 *     `failedMounts` names it. The revision is live and serving a SUBSET of its
 *     routes; roll back rather than investigate in production. (Retries here
 *     are wasted — a bad module fails identically in every fresh isolate — but
 *     503 stays retryable because a genuinely cold one may not be ready yet.)
 *
 * Run: npm run deploy:smoke
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export const PROJECT_REF = 'vpjmdsltwrnpefzcgdmz';
export const DEFAULT_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/make-server-91ed8379`;

/**
 * Same public anon key the SPA ships. Used only to prove the server still
 * rejects it as a user credential (S1 stay-closed). Never treated as auth.
 */
export const PUBLIC_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZwam1kc2x0d3JucGVmemNnZG16Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAzNDcxNjUsImV4cCI6MjA3NTkyMzE2NX0.JeGS_wxI-iw6Tz2fTIwRMBT59oUEf0g1Q0ySvwhdSRg';

export const RETRYABLE_STATUSES = new Set([502, 503, 504]);

/**
 * Probe table. Status codes were re-verified against production on 2026-08-24.
 * Adding a probe that expects 200 on a gated route is how this gate goes
 * vacuous — the structural test forbids it.
 *
 * `auth: 'none'` — no Authorization header (app must 401 on gated paths).
 * `auth: 'anon'` — Bearer public anon key (must 401 AUTH_INVALID, not admin).
 *
 * `surface` — 'gated' means the route MUST reject an unauthenticated caller;
 * 'public' means it MUST answer one. The structural test enforces that no
 * gated probe expects 200 and no public probe expects 401, which is what stops
 * this table from going vacuous by drift rather than by a hardcoded path list.
 *
 * @typedef {{
 *   name: string,
 *   path: string,
 *   expectedStatus: number,
 *   json?: Record<string, string | boolean>,
 *   auth: 'none' | 'anon',
 *   surface: 'public' | 'gated',
 *   method?: 'GET' | 'POST' | 'PUT',
 *   body?: unknown,
 * }} Probe
 */

/** @type {Probe[]} */
export const PROBES = [
  {
    name: 'liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'readiness',
    path: '/health/ready',
    expectedStatus: 200,
    json: { status: 'ready' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'kv-store unauthenticated',
    surface: 'gated',
    path: '/kv-store/__smoke_probe__',
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'documents unauthenticated',
    surface: 'gated',
    path: '/documents/',
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'profile unauthenticated',
    surface: 'gated',
    path: '/profile/personal-info',
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'kv-store anon-key-as-bearer',
    surface: 'gated',
    path: '/kv-store/__smoke_probe__',
    expectedStatus: 401,
    json: { code: 'AUTH_INVALID' },
    auth: 'anon',
  },
  // ── Public surface (roadmap §7.2/§7.3 prerequisite) ───────────────────────
  // The flip to `verify_jwt = true` breaks EXACTLY these routes if the public
  // surface is got wrong, and breaks them silently — health would stay green
  // while signup 401s at the gateway. Probing them here is what makes the flip
  // reversible on evidence instead of on a bug report from a customer.
  //
  // Both are side-effect free by construction, which is why these two were
  // chosen over a real form submit: signup runs validateBody(PublicSignupSchema)
  // BEFORE it touches Supabase Auth, so an empty body is rejected at the schema
  // and creates no user; the contact-form descriptor is a pure read that sends
  // no email.
  {
    name: 'signup reachable without a token',
    surface: 'public',
    path: '/auth-signup/signup',
    method: 'POST',
    body: {},
    expectedStatus: 400,
    // The envelope is `{ error: 'Validation failed', message?, errors? }` —
    // `validate.ts` `rejection()`. There is NO `code` field on it. An earlier
    // draft asserted `code: 'VALIDATION_ERROR'`, which would have failed this
    // BLOCKING gate on every healthy deploy, after the revision was already
    // live. `validateBodyEnvelopeMatches` in the smoke's test suite pins the two
    // together against the real server source so they cannot drift apart again.
    json: { error: 'Validation failed' },
    auth: 'none',
  },
  {
    name: 'lead-gen form reachable without a token',
    surface: 'public',
    path: '/contact-form/',
    expectedStatus: 200,
    json: { service: 'contact-form' },
    auth: 'none',
  },
];

/**
 * The will builder's function, deployed and checked after the main one
 * (`node scripts/ops/post-deploy-smoke.mjs --function wills`).
 */
export const WILLS_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/wills`;

/**
 * The same questions as the table above, asked of the `wills` function: did
 * it boot, does a gated route refuse a caller with no session, and do the
 * two public routes answer one. The gateway's JWT check is off for this
 * function (supabase/config.toml), so the 401s below can only come from the
 * function's own guard.
 *
 * The probe of the check of a will's code sends an empty body, which the
 * route refuses before it counts the caller or reads the database: it shows
 * the route is reachable without a token and touches nothing. The status
 * probe reads one setting, and expects an answer either way: whether the
 * builder is on for clients is the owner's choice, not a fault.
 *
 * @type {Probe[]}
 */
export const WILLS_PROBES = [
  {
    name: 'wills liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy', service: 'wills' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'wills verify reachable without a token',
    surface: 'public',
    path: '/verify',
    method: 'POST',
    body: {},
    expectedStatus: 400,
    json: { code: 'VERIFY_WHAT' },
    auth: 'none',
  },
  {
    name: 'wills status reachable without a token',
    surface: 'public',
    path: '/status',
    expectedStatus: 200,
    auth: 'none',
  },
  {
    name: 'wills assess unauthenticated',
    surface: 'gated',
    path: '/assess',
    method: 'POST',
    body: {},
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'wills assess anon-key-as-bearer',
    surface: 'gated',
    path: '/assess',
    method: 'POST',
    body: {},
    expectedStatus: 401,
    json: { code: 'AUTH_INVALID' },
    auth: 'anon',
  },
];

/**
 * The push notifications function, deployed and checked after `wills`
 * (`node scripts/ops/post-deploy-smoke.mjs --function notifications`).
 */
export const NOTIFICATIONS_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/notifications`;

/**
 * Did it boot, and do its routes refuse a caller with no session. The
 * gateway's JWT check is off for this function (supabase/config.toml), so the
 * 401s below can only come from the function's own guard.
 *
 * @type {Probe[]}
 */
export const NOTIFICATIONS_PROBES = [
  {
    name: 'notifications liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy', service: 'notifications' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'notifications config unauthenticated',
    surface: 'gated',
    path: '/push/config',
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'notifications register anon-key-as-bearer',
    surface: 'gated',
    path: '/push/devices',
    method: 'POST',
    body: {},
    expectedStatus: 401,
    json: { code: 'AUTH_INVALID' },
    auth: 'anon',
  },
  {
    // Postgres calls this with the cron token; anyone else is refused.
    name: 'notifications dispatch without the cron token',
    surface: 'gated',
    path: '/push/dispatch',
    method: 'POST',
    body: {},
    expectedStatus: 401,
    json: { code: 'CRON_AUTH_REQUIRED' },
    auth: 'none',
  },
];

/**
 * The fund library function, deployed and checked after `notifications`
 * (`node scripts/ops/post-deploy-smoke.mjs --function funds`).
 */
export const FUNDS_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/funds`;

/**
 * Did it boot, and do its routes refuse a caller with no session. The
 * gateway's JWT check is off for this function (supabase/config.toml), so the
 * 401s below can only come from the function's own guard.
 *
 * @type {Probe[]}
 */
export const FUNDS_PROBES = [
  {
    name: 'funds liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy', service: 'funds' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'funds library unauthenticated',
    surface: 'gated',
    path: '/library',
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'funds add anon-key-as-bearer',
    surface: 'gated',
    path: '/library',
    method: 'POST',
    body: {},
    expectedStatus: 401,
    json: { code: 'AUTH_INVALID' },
    auth: 'anon',
  },
];

/** @type {Probe[]} */
const MANUAL_PROBES = [
  {
    name: 'operating manual liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy', service: 'operating-manual' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'skills unauthenticated',
    surface: 'gated',
    path: '/skills',
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'skills anon-key-as-bearer',
    surface: 'gated',
    path: '/skills',
    method: 'POST',
    body: {},
    expectedStatus: 401,
    json: { code: 'AUTH_INVALID' },
    auth: 'anon',
  },
];

/**
 * "Email me my report" on the public calculators, deployed and checked after
 * `funds` (`node scripts/ops/post-deploy-smoke.mjs --function calculators`).
 */
export const CALCULATORS_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/calculators`;

/**
 * Did it boot, and is the report route there. The route answers without a
 * session, so the probe sends a request that is not a report: it is refused
 * before anything is counted, stored or emailed.
 *
 * @type {Probe[]}
 */
export const CALCULATORS_PROBES = [
  {
    name: 'calculators liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy', service: 'calculators' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'calculators report refuses a request that is not one',
    surface: 'public',
    path: '/report',
    method: 'POST',
    body: {},
    expectedStatus: 400,
    json: { code: 'VALIDATION_FAILED' },
    auth: 'anon',
  },
];

/**
 * Documents made for a client from their records, deployed and checked after
 * `calculators` (`node scripts/ops/post-deploy-smoke.mjs --function reports`).
 */
export const REPORTS_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/reports`;

/**
 * Did it boot, and does the policy summary refuse a caller without a session
 * (or with only the anon key) before reading anything.
 *
 * @type {Probe[]}
 */
export const REPORTS_PROBES = [
  {
    name: 'reports liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy', service: 'reports' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'reports policy summary unauthenticated',
    surface: 'gated',
    path: '/policy-summary/smoke-probe',
    method: 'POST',
    body: {},
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'reports policy summary anon-key-as-bearer',
    surface: 'gated',
    path: '/policy-summary/smoke-probe',
    method: 'POST',
    body: {},
    expectedStatus: 401,
    json: { code: 'AUTH_INVALID' },
    auth: 'anon',
  },
  {
    name: 'reports proceeds on death unauthenticated',
    surface: 'gated',
    path: '/proceeds/smoke-probe',
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
];

/**
 * The Agent Hub's MCP server for outside agents, deployed and checked after
 * `reports` (`node scripts/ops/post-deploy-smoke.mjs --function agent-hub`).
 */
export const AGENT_HUB_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/agent-hub`;

/**
 * Did it boot, does it tell an agent where to sign in, under its own address
 * (an agent stops if `resource` is not the address it called), and does it
 * refuse a caller without an agent's token before running a tool. The last one
 * sends a file to an address nobody was given: the answer comes from the
 * database, so it is also red when the migration for it is missing.
 *
 * @type {Probe[]}
 */
export const AGENT_HUB_PROBES = [
  {
    name: 'agent hub liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy', service: 'agent-hub' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'agent hub sign-in metadata',
    path: '/mcp/.well-known/oauth-protected-resource',
    expectedStatus: 200,
    json: { resource: `${AGENT_HUB_BASE}/mcp` },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'agent hub tools unauthenticated',
    surface: 'gated',
    path: '/mcp',
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    expectedStatus: 401,
    json: { error: 'Invalid or expired token' },
    auth: 'none',
  },
  {
    name: 'agent hub tools anon-key-as-bearer',
    surface: 'gated',
    path: '/mcp',
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    expectedStatus: 401,
    json: { error: 'Invalid or expired token' },
    auth: 'anon',
  },
  {
    name: 'agent hub file for an unknown address',
    surface: 'gated',
    path: `/files/${'A'.repeat(43)}`,
    method: 'PUT',
    expectedStatus: 404,
    json: { saved: false },
    auth: 'none',
  },
];

/**
 * Records of Advice, deployed and checked after `agent-hub`
 * (`node scripts/ops/post-deploy-smoke.mjs --function advice-records`).
 */
export const ADVICE_RECORDS_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/advice-records`;

/**
 * Did it boot, and do the records refuse a caller without a session (or with
 * only the anon key) before reading anything.
 *
 * @type {Probe[]}
 */
export const ADVICE_RECORDS_PROBES = [
  {
    name: 'advice records liveness',
    path: '/health',
    expectedStatus: 200,
    json: { status: 'healthy', service: 'advice-records' },
    auth: 'none',
    surface: 'public',
  },
  {
    name: 'advice records list unauthenticated',
    surface: 'gated',
    path: '',
    expectedStatus: 401,
    json: { code: 'AUTH_REQUIRED' },
    auth: 'none',
  },
  {
    name: 'advice records document anon-key-as-bearer',
    surface: 'gated',
    path: '/smoke-probe/pdf',
    expectedStatus: 401,
    json: { code: 'AUTH_INVALID' },
    auth: 'anon',
  },
];

/**
 * What `--function <name>` selects. With no flag the main function is checked,
 * as it always was.
 */
export const FUNCTIONS = {
  'make-server-91ed8379': { probes: PROBES, baseUrl: undefined },
  wills: { probes: WILLS_PROBES, baseUrl: process.env.NW_WILLS_FUNCTION_URL ?? WILLS_BASE },
  'operating-manual': {
    probes: MANUAL_PROBES,
    baseUrl:
      process.env.NW_OPERATING_MANUAL_FUNCTION_URL ??
      `https://${PROJECT_REF}.supabase.co/functions/v1/operating-manual`,
  },
  notifications: {
    probes: NOTIFICATIONS_PROBES,
    baseUrl: process.env.NW_NOTIFICATIONS_FUNCTION_URL ?? NOTIFICATIONS_BASE,
  },
  funds: { probes: FUNDS_PROBES, baseUrl: process.env.NW_FUNDS_FUNCTION_URL ?? FUNDS_BASE },
  calculators: {
    probes: CALCULATORS_PROBES,
    baseUrl: process.env.NW_CALCULATORS_FUNCTION_URL ?? CALCULATORS_BASE,
  },
  reports: {
    probes: REPORTS_PROBES,
    baseUrl: process.env.NW_REPORTS_FUNCTION_URL ?? REPORTS_BASE,
  },
  'agent-hub': {
    probes: AGENT_HUB_PROBES,
    baseUrl: process.env.NW_AGENT_HUB_FUNCTION_URL ?? AGENT_HUB_BASE,
  },
  'advice-records': {
    probes: ADVICE_RECORDS_PROBES,
    baseUrl: process.env.NW_ADVICE_RECORDS_FUNCTION_URL ?? ADVICE_RECORDS_BASE,
  },
};

/**
 * @param {string[]} argv
 * @returns {keyof typeof FUNCTIONS}
 */
export function functionFromArgs(argv) {
  const flag = argv.indexOf('--function');
  if (flag === -1) return 'make-server-91ed8379';
  const name = argv[flag + 1];
  if (!name || !Object.hasOwn(FUNCTIONS, name)) {
    throw new Error(
      `--function needs one of: ${Object.keys(FUNCTIONS).join(', ')} (got ${JSON.stringify(name)})`,
    );
  }
  return /** @type {keyof typeof FUNCTIONS} */ (name);
}

/**
 * @param {Probe} probe
 * @param {{ status: number, body: unknown }} response
 * @returns {string[]}
 */
export function evaluateProbe(probe, response) {
  const failures = [];
  if (response.status !== probe.expectedStatus) {
    failures.push(`status ${response.status} !== ${probe.expectedStatus}`);
  }
  if (probe.json) {
    if (
      response.body === null ||
      typeof response.body !== 'object' ||
      Array.isArray(response.body)
    ) {
      failures.push(`body is not a JSON object (got ${JSON.stringify(response.body)})`);
    } else {
      for (const [key, value] of Object.entries(probe.json)) {
        const actual = /** @type {Record<string, unknown>} */ (response.body)[key];
        if (actual !== value) {
          failures.push(`body.${key} ${JSON.stringify(actual)} !== ${JSON.stringify(value)}`);
        }
      }
    }
  }
  return failures;
}

export function isRetryableStatus(status) {
  return RETRYABLE_STATUSES.has(status);
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

/**
 * Rejects when `signal` aborts, including after headers have already arrived.
 * Real `fetch()` aborts body reads via the same signal; mocked responses that
 * stall in `.text()` still need this race so the 45s gate cannot hang.
 *
 * @param {AbortSignal} signal
 * @returns {Promise<never>}
 */
function aborted(signal) {
  return new Promise((_, reject) => {
    const rejectAbort = () => {
      reject(
        signal.reason instanceof Error ? signal.reason : new Error('The operation was aborted'),
      );
    };
    if (signal.aborted) {
      rejectAbort();
      return;
    }
    signal.addEventListener('abort', rejectAbort, { once: true });
  });
}

/**
 * @param {{ text?: () => Promise<string>, body?: { cancel?: () => unknown } }} response
 * @param {AbortSignal} signal
 */
async function readBody(response, signal) {
  const textPromise = typeof response.text === 'function' ? response.text() : Promise.resolve('');
  try {
    return await Promise.race([textPromise, aborted(signal)]);
  } finally {
    if (signal.aborted && response.body && typeof response.body.cancel === 'function') {
      try {
        response.body.cancel();
      } catch {
        // Best-effort; a hung mock has no cancelable stream.
      }
    }
  }
}

/**
 * @param {string} url
 * @param {RequestInit} init
 * @param {{ timeoutMs: number, retries: number, fetchImpl: typeof fetch }} opts
 * @returns {Promise<{ response: Response, text: string }>}
 */
export async function fetchWithRetry(url, init, opts) {
  const { timeoutMs, retries, fetchImpl } = opts;
  let lastError = /** @type {unknown} */ (null);

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      if (isRetryableStatus(response.status) && attempt < retries) {
        clearTimeout(timer);
        await sleep(1000 * (attempt + 1));
        continue;
      }
      const text = await readBody(response, controller.signal);
      clearTimeout(timer);
      return { response, text };
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      if (attempt < retries) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Request init for a probe. Defaults to GET; a probe carrying a `body` becomes
 * a POST with a JSON content-type, which is what lets the signup probe exercise
 * the real unauthenticated path instead of a GET that would 404 and prove
 * nothing.
 *
 * @param {Probe} probe
 * @returns {RequestInit}
 */
function buildInit(probe) {
  const headers = headersFor(probe);
  if (probe.body === undefined) return { method: probe.method || 'GET', headers };
  return {
    method: probe.method || 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(probe.body),
  };
}

function headersFor(probe) {
  /** @type {Record<string, string>} */
  const headers = { Accept: 'application/json' };
  if (probe.auth === 'anon') {
    headers.Authorization = `Bearer ${PUBLIC_ANON_KEY}`;
    headers.apikey = PUBLIC_ANON_KEY;
  }
  return headers;
}

/**
 * @param {{
 *   probes?: Probe[],
 *   baseUrl?: string,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   retries?: number,
 *   log?: (line: string) => void,
 * }} [options]
 */
export async function runSmoke(options = {}) {
  const probes = options.probes ?? PROBES;
  const baseUrl = (options.baseUrl ?? process.env.NW_EDGE_FUNCTION_URL ?? DEFAULT_BASE).replace(
    /\/$/,
    '',
  );
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 45_000;
  const retries = options.retries ?? 2;
  const log = options.log ?? ((line) => process.stdout.write(`${line}\n`));

  const results = [];
  let failed = 0;

  for (const probe of probes) {
    const url = `${baseUrl}${probe.path}`;
    const started = Date.now();
    try {
      const { response, text } = await fetchWithRetry(url, buildInit(probe), {
        timeoutMs,
        retries,
        fetchImpl,
      });
      let body = /** @type {unknown} */ (null);
      try {
        body = JSON.parse(text);
      } catch {
        body = text.slice(0, 200);
      }
      const failures = evaluateProbe(probe, { status: response.status, body });
      const elapsedMs = Date.now() - started;
      const requestId =
        response.headers.get('x-request-id') ||
        (body && typeof body === 'object' && !Array.isArray(body)
          ? /** @type {Record<string, unknown>} */ (body).requestId
          : undefined);
      if (failures.length > 0) {
        failed += 1;
        log(
          `FAIL  ${probe.name}  ${response.status}  ${elapsedMs}ms  ${failures.join('; ')}` +
            (requestId ? `  requestId=${requestId}` : ''),
        );
      } else {
        log(`PASS  ${probe.name}  ${response.status}  ${elapsedMs}ms`);
      }
      results.push({ probe, status: response.status, failures, elapsedMs });
    } catch (error) {
      failed += 1;
      const elapsedMs = Date.now() - started;
      const message = error instanceof Error ? error.message : String(error);
      log(`FAIL  ${probe.name}  network  ${elapsedMs}ms  ${message}`);
      results.push({
        probe,
        status: 0,
        failures: [`network: ${message}`],
        elapsedMs,
      });
    }
  }

  return { failed, results, baseUrl };
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(resolve(entry)).href;
  } catch {
    return /post-deploy-smoke\.mjs$/i.test(entry.replaceAll('\\', '/'));
  }
}

async function main() {
  const target = FUNCTIONS[functionFromArgs(process.argv.slice(2))];
  const { failed, baseUrl } = await runSmoke({ probes: target.probes, baseUrl: target.baseUrl });
  if (failed > 0) {
    process.stdout.write(
      `\nPost-deploy smoke failed (${failed} probe(s)) against ${baseUrl}.\n` +
        'A bad revision is already live. Rollback: gh workflow run deploy-supabase-function.yml -f revision=<last-green-sha>,\n' +
        'or revert the merge on main.\n',
    );
    process.exit(1);
  }
  process.stdout.write(`\nPost-deploy smoke passed against ${baseUrl}.\n`);
}

if (invokedDirectly()) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack || error.message : error}\n`);
    process.exit(1);
  });
}
