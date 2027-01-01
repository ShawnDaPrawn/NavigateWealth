// @vitest-environment node
// Load the thin wrappers that the deployment workflow actually ships. A health
// response alone would miss an entrypoint wired to an app without its guards.
import { afterAll, afterEach, expect, it, vi } from 'vitest';

const entries = [
  {
    service: 'advice-records',
    boot: () => import('../../../../supabase/functions/advice-records/index.ts'),
    route: '/contracts',
  },
  {
    service: 'agent-hub',
    boot: () => import('../../../../supabase/functions/agent-hub/index.ts'),
    route: '/mcp',
  },
  {
    service: 'calculators',
    boot: () => import('../../../../supabase/functions/calculators/index.ts'),
    route: '/report',
  },
  {
    service: 'funds',
    boot: () => import('../../../../supabase/functions/funds/index.ts'),
    route: '/library',
  },
  {
    service: 'notifications',
    boot: () => import('../../../../supabase/functions/notifications/index.ts'),
    route: '/push/devices',
  },
  {
    service: 'operating-manual',
    boot: () => import('../../../../supabase/functions/operating-manual/index.ts'),
    route: '/published',
  },
  {
    service: 'reports',
    boot: () => import('../../../../supabase/functions/reports/index.ts'),
    route: '/proceeds/example',
  },
  {
    service: 'wills',
    boot: () => import('../../../../supabase/functions/wills/index.ts'),
    route: '/drafts',
  },
];

const origin = 'https://portal.example.invalid';
const { log, info } = console;
afterAll(() => {
  // Each Edge isolate redirects its stdout. Restore the host test runner's console.
  Object.assign(console, { log, info });
});
afterEach(() => vi.unstubAllGlobals());

it.each(entries)(
  '$service starts with a public health check and its request guard',
  async ({ service, boot, route }) => {
    const serve = vi.fn<(handler: (request: Request) => Promise<Response>) => void>();
    const network = vi.fn().mockRejectedValue(new Error('Unexpected external request'));
    vi.stubGlobal('Deno', {
      serve,
      env: { get: (name: string) => (name === 'NW_ALLOWED_ORIGINS' ? origin : undefined) },
    });
    vi.stubGlobal('fetch', network);
    await boot();
    expect(serve).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
    const handler = serve.mock.calls[0][0];
    const base = 'https://edge.example.invalid/' + service;
    const requestId = 'startup-' + service;
    const probe = await handler(
      new Request(base + '/health', {
        headers: { origin, 'x-request-id': requestId },
      }),
    );
    expect(probe.status).toBe(200);
    expect(probe.headers.get('x-request-id')).toBe(requestId);
    expect(probe.headers.get('access-control-allow-origin')).toBe(origin);
    expect(await probe.json()).toMatchObject({ service, status: 'healthy', requestId });

    const headers = new Headers({ origin: 'https://other.example.invalid' });
    // The calculator route is public. It must reject an oversized submission
    // before incrementing its rate limiter or sending a report.
    if (service === 'calculators') headers.set('content-length', String(16 * 1024 + 1));
    const response = await handler(
      new Request(base + route, {
        headers,
        method: service === 'agent-hub' || service === 'calculators' ? 'POST' : 'GET',
      }),
    );
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    if (service === 'calculators') {
      expect(response.status).toBe(413);
      expect(await response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    } else if (service === 'agent-hub') {
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'Origin not allowed' });
      const anonymous = await handler(
        new Request(base + route, { method: 'POST', headers: { origin } }),
      );
      expect(anonymous.status).toBe(401);
      expect(await anonymous.json()).toEqual({ error: 'Invalid or expired token' });
    } else {
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: 'AUTH_REQUIRED' });
    }
    expect(network).not.toHaveBeenCalled();
  },
);
