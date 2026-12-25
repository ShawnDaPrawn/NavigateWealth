import { afterEach, expect, it, vi } from 'vitest';
import { pushApi } from '../pushApi';

const token = vi.hoisted(() => vi.fn());
vi.mock('../../api/client', () => ({ api: { getAccessToken: token } }));
vi.mock('../../supabase/info', () => ({ supabaseUrl: 'https://db.example.org' }));
afterEach(() => vi.unstubAllGlobals());

it('stops before requesting devices if the client session has expired', async () => {
  vi.stubGlobal('fetch', vi.fn());
  token.mockResolvedValueOnce(null);
  await expect(pushApi.devices()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
  expect(fetch).not.toHaveBeenCalled();
});

it('scopes admin device removal to the encoded client and device identifiers', async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ removed: true }));
  vi.stubGlobal('fetch', send);
  token.mockResolvedValueOnce('session');
  expect(await pushApi.adminRevoke('client/1', 'device#1')).toEqual({ removed: true });
  expect(send).toHaveBeenCalledWith(
    'https://db.example.org/functions/v1/notifications/admin/users/client%2F1/push/devices/device%231/revoke',
    {
      method: 'POST',
      headers: { Authorization: 'Bearer session', 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
});

it('preserves the error code and handles a non-JSON service outage', async () => {
  token.mockResolvedValueOnce('session').mockResolvedValueOnce('session');
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ error: 'Denied', code: 'NOT_ALLOWED' }, { status: 403 }),
      )
      .mockResolvedValueOnce(new Response('Unavailable', { status: 503 })),
  );
  await expect(pushApi.adminOverview('client')).rejects.toMatchObject({
    message: 'Denied',
    code: 'NOT_ALLOWED',
  });
  await expect(pushApi.config()).rejects.toMatchObject({
    message: 'Request failed (503)',
    code: 'REQUEST_FAILED',
  });
});
