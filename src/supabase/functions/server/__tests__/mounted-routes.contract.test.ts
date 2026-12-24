// @vitest-environment node
// Use native Request here. The jsdom shim loses the POST body and method
// when lazy-router copies a Request while stripping the mount prefix.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, SERVER_PREFIX } from '../create-app.ts';
import { kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key',
    PORTAL_WORKER_SECRET: 'test-worker',
    CRON_SECRET: 'test-cron',
  };
  vi.stubGlobal('Deno', { env: { get: (key: string) => env[key] } });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected external request')));
});
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const app = createApp();
// Run one real request through every mounted prefix, including older FNA
// aliases. More detailed domain suites cover authenticated operations.
const protectedRoutes = [
  ['/admin', 'GET', '/applications'],
  ['/admin-audit', 'GET', '/log'],
  ['/admin/onboarding', 'POST', '/add'],
  ['/advice-engine', 'POST', '/fna/create'],
  ['/ai-advisor', 'GET', '/sessions'],
  ['/ai-intelligence', 'GET', '/status'],
  ['/ai-management/jobs', 'POST', '/refresh-links'],
  ['/ai-management', 'GET', '/agents'],
  ['/applications', 'POST', '/save-progress'],
  ['/auto-content', 'GET', '/configs'],
  ['/brand', 'GET', '/summary'],
  ['/broker-operations', 'GET', '/setup'],
  ['/broker-worker', 'POST', '/example/claim'],
  ['/calendar', 'GET', '/events'],
  ['/calendar-digest', 'POST', '/send-daily'],
  ['/client-birthdays', 'POST', '/send-greetings'],
  ['/client-document-summaries', 'GET', '/example'],
  ['/client-portal', 'GET', '/portfolio/example'],
  ['/client-totals-refresh', 'POST', '/process'],
  ['/clients', 'GET', '/retention/assess'],
  ['/compliance', 'GET', '/rmcp'],
  ['/compliance/entities', 'GET', ''],
  ['/compliance/jobs', 'POST', '/nightly'],
  ['/compliance/records', 'GET', '/lists'],
  ['/communication', 'POST', '/send'],
  ['/csp-report', 'GET', ''],
  ['/documents', 'GET', '/example'],
  ['/esign', 'GET', '/envelopes'],
  ['/estate-planning-fna', 'GET', '/estate-docs/example'],
  ['/fna-intake', 'GET', '/queue/list'],
  ['/fna/batch-status', 'GET', '/client/example'],
  ['/fna/estate-planning', 'GET', '/estate-docs/example'],
  ['/fna/medical', 'GET', '/client/example'],
  ['/fna/retirement', 'GET', '/client/example'],
  ['/fna/tax-planning', 'GET', '/client/example'],
  ['/form-packs', 'GET', ''],
  ['/form-requests', 'POST', ''],
  ['/form-templates', 'GET', ''],
  ['/goaml-digest', 'GET', '/latest'],
  ['/ina/investment', 'GET', '/client/example/auto-populate'],
  ['/integrations', 'GET', '/portal-flows/example'],
  ['/integrations/portfolio-agents', 'GET', ''],
  ['/integrations/portfolio-table', 'GET', '/providers'],
  ['/issuing', 'GET', '/cardholders'],
  ['/kv-cleanup', 'GET', '/status'],
  ['/kv-store', 'GET', '/example'],
  ['/linkedin', 'GET', '/auth-url'],
  ['/linktree', 'GET', '/links'],
  ['/mcp/broker-operations', 'POST', ''],
  ['/medical-fna', 'GET', '/client/example'],
  ['/net-worth-snapshots', 'GET', '/example'],
  ['/newsletter-intake', 'GET', '/lists'],
  ['/newsletter-studio', 'GET', '/dashboard'],
  ['/notes', 'GET', '/client/example'],
  ['/openclaw', 'GET', '/events/latest'],
  ['/password-vault', 'GET', ''],
  ['/personnel', 'GET', '/list'],
  ['/policy-document-intake', 'POST', '/process'],
  ['/prefill', 'GET', '/forms'],
  ['/product-management', 'GET', '/providers'],
  ['/profile', 'GET', '/personal-info'],
  ['/publications', 'POST', '/articles/example/archive'],
  ['/publications-ai', 'POST', '/generate'],
  ['/quality-issues', 'POST', '/automation/run'],
  ['/refund-clusters', 'GET', ''],
  ['/reporting', 'GET', '/dashboard'],
  ['/requests', 'GET', '/templates'],
  ['/resources', 'GET', '/admin/legal-documents'],
  ['/retirement-fna', 'GET', '/client/example'],
  ['/risk-planning-fna', 'GET', '/client/example/latest'],
  ['/security', 'GET', '/example/status'],
  ['/setup', 'POST', '/database'],
  ['/sitemap', 'POST', '/publish'],
  ['/social-assets', 'GET', '/batches'],
  ['/social-library', 'GET', '/channels'],
  ['/social-marketing', 'GET', '/channels'],
  ['/social-media-ai', 'GET', '/history'],
  ['/social-partners', 'GET', ''],
  ['/submissions', 'GET', '/count/new'],
  ['/task-checklists', 'GET', '/example'],
  ['/task-comments', 'GET', '/example'],
  ['/tasks', 'GET', '/all'],
  ['/tasks-digest', 'GET', '/status'],
  ['/tax-agent', 'GET', '/sessions/client/example'],
  ['/tax-planning-fna', 'GET', '/client/example'],
  ['/todo', 'GET', '/due-today'],
  ['/transcription', 'POST', '/transcribe'],
  ['/treasury', 'GET', '/balance'],
  ['/vasco', 'GET', '/feedback'],
  ['/will-chat', 'POST', '/create-session'],
] as const;

const forms = [
  ['/auth', '/login', 'email'],
  ['/auth-signup', '/signup', 'email'],
  ['/consultation', '/request', 'name'],
  ['/contact-form', '/submit', 'firstName'],
  ['/newsletter', '/subscribe', 'email'],
  ['/quote-request', '/submit', 'firstName'],
] as const;

const publicRoutes = [
  [
    '/mcp/password-vault',
    'GET',
    '/.well-known/oauth-protected-resource',
    200,
    { authorization_servers: ['https://www.navigatewealth.co'], scopes_supported: ['vault'] },
  ],
  ['/broker-token', 'POST', '', 400, { error: 'invalid_request' }],
  [
    '/fna',
    'GET',
    '/types',
    200,
    { fna_types: expect.arrayContaining([expect.objectContaining({ id: 'risk-planning' })]) },
  ],
  ['/newsletter-site', 'GET', '/newsletters', 200, { success: true, newsletters: [] }],
  [
    '/rss-proxy',
    'GET',
    '?url=https://example.invalid/feed',
    403,
    { error: 'URL domain not allowed' },
  ],
] as const;

async function send(base: string, method: string, path: string) {
  const res = await app.request(SERVER_PREFIX + base + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-request-id': 'route-contract-01' },
    body: method === 'POST' ? '{}' : undefined,
  });
  expect(res.headers.get('x-request-id')).toBe('route-contract-01');
  return res;
}

describe('anonymous requests through the mounted API', () => {
  beforeEach(() => {
    kvStore.clear();
    vi.clearAllMocks();
  });
  afterEach(() => {
    expect(fetch).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });

  it('covers every registered prefix once, including legacy paths', () => {
    const mounted = app.routes
      .filter((route) => route.path.endsWith('/*') && route.path.startsWith(SERVER_PREFIX + '/'))
      .map((route) => route.path.slice(SERVER_PREFIX.length, -2));
    const tested = [...protectedRoutes, ...forms, ...publicRoutes].map(([base]) => base);
    expect(tested.sort()).toEqual(mounted.sort());
  });

  it.each(protectedRoutes)('%s rejects anonymous %s %s', async (base, method, path) => {
    const res = await send(base, method, path);
    expect(res.status).toBe(401);
    const error = res.headers.get('content-type')?.includes('application/json')
      ? (await res.json()).error
      : await res.text();
    expect(error).toMatch(/unauthorized|authentication required|invalid or expired vault token/i);
  });

  it.each(forms)('%s rejects an empty POST to %s with a field error', async (base, path, field) => {
    const res = await send(base, 'POST', path);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: 'Validation failed',
      errors: { [field]: [expect.any(String)] },
    });
  });

  it.each(publicRoutes)('%s handles public %s %s', async (base, method, path, status, body) => {
    const res = await send(base, method, path);
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject(body);
  });
});
