import { afterEach, expect, it, vi } from 'vitest';
import {
  dispatchPortalGitHubAction,
  uploadPortalLiveView,
} from '../integrations-portal-runtime.ts';
import type { PortalSyncJob } from '../integrations-portal-types.ts';

const job = { id: 'j1', runMode: 'dry-run' } as PortalSyncJob;
const storage = {
  listBuckets: vi.fn(),
  createBucket: vi.fn(),
  from: vi.fn().mockReturnThis(),
  upload: vi.fn(),
  createSignedUrl: vi.fn(),
};
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ storage }) }));
afterEach(() => vi.unstubAllGlobals());

it('keeps the job queued for manual recovery on missing configuration or dispatch failure', async () => {
  const env: Record<string, string> = {};
  vi.stubGlobal('Deno', { env: { get: (key: string) => env[key] } });
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  expect(await dispatchPortalGitHubAction(job)).toMatchObject({ automationHost: 'manual' });
  expect(send).not.toHaveBeenCalled();
  env.NW_GITHUB_ACTIONS_TOKEN = 'test';
  env.NW_GITHUB_ACTIONS_API_BASE = 'https://actions.example.test/';
  env.NW_GITHUB_ACTIONS_REPO = 'team/provider';
  send
    .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ message: 'Bad credentials' }, { status: 401 }))
    .mockResolvedValueOnce(
      Response.json({ workflow_run_id: 57, html_url: 'https://example.test/57' }),
    );
  expect((await dispatchPortalGitHubAction(job)).actionsDispatchError).toContain('HTTP 503');
  expect((await dispatchPortalGitHubAction(job)).actionsDispatchError).toContain('GitHub rejected');
  expect(await dispatchPortalGitHubAction(job)).toMatchObject({
    automationHost: 'github_actions',
    actionsRunId: 57,
    actionsRunUrl: 'https://example.test/57',
  });
  const [url, init] = send.mock.calls[2];
  expect(url).toBe(
    'https://actions.example.test/repos/team/provider/actions/workflows/provider-portal-worker.yml/dispatches',
  );
  expect(JSON.parse(init.body)).toMatchObject({ inputs: { job_id: 'j1', run_mode: 'dry-run' } });
});

it('requires private storage and a signed receipt before exposing a live view', async () => {
  vi.stubGlobal('Deno', { env: { get: vi.fn() } });
  storage.listBuckets.mockResolvedValue({ data: [] });
  storage.createBucket.mockResolvedValue({ error: null });
  storage.upload.mockResolvedValue({ error: null });
  storage.createSignedUrl
    .mockResolvedValueOnce({ data: {} })
    .mockResolvedValueOnce({ data: { signedUrl: 'signed' } });
  const file = new File(['preview'], 'capture.png', { type: 'image/png' });
  await expect(
    uploadPortalLiveView(job, new File([], 'x', { type: 'text/plain' })),
  ).rejects.toThrow(/JPEG or PNG/);
  expect(storage.upload).not.toHaveBeenCalled();
  expect(storage.createBucket).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ public: false }),
  );
  await expect(uploadPortalLiveView(job, file)).rejects.toThrow('missing signed URL');
  expect(
    await uploadPortalLiveView(job, file, { pageTitle: '  Premiums  ', note: ' ' }),
  ).toMatchObject({
    storageKey: 'portal-jobs/j1/live-view.png',
    signedUrl: 'signed',
    pageTitle: 'Premiums',
    note: undefined,
  });
  expect(storage.createSignedUrl).toHaveBeenCalledWith('portal-jobs/j1/live-view.png', 3600);
});
