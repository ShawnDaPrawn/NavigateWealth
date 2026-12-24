// @vitest-environment node
import { afterEach, expect, expectTypeOf, it, vi } from 'vitest';
import {
  EVENT_TYPE_LABELS,
  EVENT_TYPE_COLORS,
  type CalendarEvent,
} from '../../../../shared/types/calendar.ts';
import { getReportingSupabaseClient } from '../reporting-service-helpers.ts';

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock('../supabase-sdk.ts', () => ({ createClient }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('serves the public health probe from the deployed entrypoint and sends diagnostics to stderr', async () => {
  const serve = vi.fn();
  vi.stubGlobal('Deno', { serve, env: { get: () => undefined } });
  const { log, info } = console;
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await import('../index.tsx');
    expect(serve).toHaveBeenCalledTimes(1);
    const handler = serve.mock.calls[0][0];
    const res = await handler(new Request('https://example.test/make-server-91ed8379/health'));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'healthy' });
    console.log('diagnostic', 42);
    console.info('complete');
    expect(error).toHaveBeenCalledWith('diagnostic', 42);
    expect(error).toHaveBeenCalledWith('complete');
  } finally {
    Object.assign(console, { log, info });
  }
});

it('constructs reporting clients with the configured service identity', () => {
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://reports.example.test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  };
  vi.stubGlobal('Deno', { env: { get: (key: string) => env[key] } });
  const client = { from: vi.fn() };
  createClient.mockReturnValue(client);
  expect(getReportingSupabaseClient()).toBe(client);
  expect(createClient).toHaveBeenCalledWith(env.SUPABASE_URL, 'test-service');
});

it('keeps the calendar API type-only and supplies a client label and colour for each event kind', async () => {
  const api = await import('../calendar-types.ts');
  expect(Object.keys(api)).toEqual([]);
  expectTypeOf<import('../calendar-types.ts').CalendarEvent>().toEqualTypeOf<CalendarEvent>();
  expect(Object.keys(EVENT_TYPE_COLORS).sort()).toEqual(Object.keys(EVENT_TYPE_LABELS).sort());
  expect(EVENT_TYPE_LABELS.consultation).toBe('Consultation');
});
