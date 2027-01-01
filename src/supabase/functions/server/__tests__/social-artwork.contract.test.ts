// @vitest-environment node
/**
 * Market artwork: what the job and the routes do with what the model and the
 * database answer. The database's own decisions (when a run may start, who draws
 * a picture) are tested on the real functions in
 * quality/migrations-from-empty.test.mjs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { request, routeRegistrations } from './helpers/contract-harness.ts';
import { pagesOpened, usableEvents } from '../social/social-artwork-research.ts';
import type { Artwork, ArtworkRun } from '../social/social-artwork-types.ts';
import app from '../social/social-artwork-routes.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
const cron = vi.hoisted(() => ({ authorized: false }));
const repo = vi.hoisted(() => ({
  startRun: vi.fn(),
  updateRun: vi.fn(),
  recentRuns: vi.fn(),
  runsToShow: vi.fn(),
  lastReadyRun: vi.fn(),
  findArtwork: vi.fn(),
  addArtworks: vi.fn(),
  claimArtworks: vi.fn(),
  updateArtwork: vi.fn(),
  updateDraft: vi.fn(),
  artworksOf: vi.fn(),
  countToDraw: vi.fn(),
  readSwitch: vi.fn(),
  writeSwitch: vi.fn(),
}));
const pictures = vi.hoisted(() => ({ drawImage: vi.fn(), upload: vi.fn(), prompt: vi.fn() }));

vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'ADMIN_REQUIRED',
  ),
}));
vi.mock('../cron-auth.ts', () => ({ isAuthorizedCronRequest: async () => cron.authorized }));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
vi.mock('../repositories/social-artwork-repository.ts', () => repo);
vi.mock('../ai-model-config.ts', async (original) => ({
  ...(await original<typeof import('../ai-model-config.ts')>()),
  getOpenAIKey: () => 'test',
  resolvePreferredModel: async () => 'a-model',
}));
vi.mock('../social/social-assets-service.ts', () => ({
  getSettings: async () => ({ style_guide: 'Plain words.', compliance_rules: 'No promises.' }),
}));
vi.mock('../social/social-image-client.ts', () => ({ drawImage: pictures.drawImage }));
vi.mock('../social/social-media-ai-images.ts', () => ({
  ensureImageBucket: vi.fn(),
  buildBrandedImagePrompt: pictures.prompt,
  uploadImageToStorage: pictures.upload,
  signImages: async (paths: string[]) => new Map(paths.map((path) => [path, `signed:${path}`])),
}));

const ID = '11111111-1111-4111-8111-111111111111';
const run = {
  id: 'run-1',
  status: 'researching',
  period_from: '2026-12-18',
  period_to: '2027-01-01',
  started_at: '2027-01-01T06:25:00Z',
} as ArtworkRun;
const artwork = {
  id: ID,
  run_id: 'run-1',
  channel: 'instagram',
  image_brief: 'A veranda',
} as Artwork;
const PAGE = 'https://www.resbank.co.za/en/home/statement';
const event = (over = {}) => ({
  title: 'Repo rate cut',
  summary: 'The repo rate fell.',
  sources: [{ title: 'SARB', url: `${PAGE}?utm_source=openai` }],
  headline: 'A little more room in the budget.',
  support: 'What a lower rate means at home.',
  image_brief: 'A couple at a table.',
  alt_text: 'A couple at a table.',
  captions: { linkedin: 'Long.', instagram: 'Short. #money', x: 'Tiny.' },
  ...over,
});
const answer = (events: unknown[]) =>
  Response.json({
    output: [
      { type: 'web_search_call', action: { sources: [{ url: PAGE }] } },
      {
        type: 'message',
        content: [{ type: 'output_text', text: JSON.stringify({ summary: 'Calm.', events }) }],
      },
    ],
  });
const send = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  cron.authorized = false;
  vi.stubGlobal('fetch', send);
  send.mockImplementation(async () => answer([event()]));
  repo.startRun.mockResolvedValue(run);
  repo.recentRuns.mockResolvedValue([run]);
  repo.runsToShow.mockResolvedValue([run]);
  repo.lastReadyRun.mockResolvedValue(null);
  repo.findArtwork.mockResolvedValue(null);
  repo.artworksOf.mockResolvedValue([]);
  repo.claimArtworks.mockResolvedValue([]);
  repo.countToDraw.mockResolvedValue(0);
  repo.readSwitch.mockResolvedValue(true);
  repo.updateDraft.mockResolvedValue(artwork);
  pictures.prompt.mockResolvedValue('prompt');
  pictures.drawImage.mockResolvedValue({
    bytes: new Uint8Array([1]),
    contentType: 'image/jpeg',
    extension: 'jpg',
    model: 'm',
  });
});

const job = (body?: unknown) =>
  request(app, '/jobs/fortnightly', { method: 'POST', auth: false, body });

describe('who may use it', () => {
  it('lets nobody in without a session, except the cron token to the job', async () => {
    for (const { method, path } of routeRegistrations(app)) {
      const url = path.replace(':id', ID);
      const res = await request(app, url, { method, auth: false });
      expect(res.status, `${method} ${path}`).toBe(401);
      expect((await request(app, url, { method, as: 'client' })).status).toBe(403);
    }
    cron.authorized = true;
    expect((await job()).status).toBe(200);
    expect((await request(app, '/', { auth: false })).status).toBe(401);
  });
});

describe('the fortnightly job', () => {
  beforeEach(() => {
    cron.authorized = true;
  });

  it('changes nothing unless it is told to', async () => {
    const { report } = await (await job({})).json();
    expect(report).toMatchObject({ dryRun: true, enabled: true });
    expect(repo.startRun).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('writes each event down for every channel, as drafts, and draws what waits', async () => {
    repo.claimArtworks.mockResolvedValueOnce([artwork]);
    const { report } = await (await job({ dryRun: false })).json();
    expect(report).toMatchObject({ started: 'run-1', drawn: 1, failed: 0, left: 0 });

    const rows = repo.addArtworks.mock.calls[0][0];
    expect(rows.map((row: Artwork) => row.channel)).toEqual(['linkedin', 'instagram', 'x']);
    expect(rows[2]).toMatchObject({ caption: 'Tiny.', event_title: 'Repo rate cut' });
    expect(rows[0]).not.toHaveProperty('status');
    expect(repo.updateRun).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({ status: 'ready' }),
    );

    expect(pictures.prompt).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'instagram', spaceForHeadline: true }),
    );
    expect(pictures.upload.mock.calls[0][1]).toMatch(/^market-artwork\/run-1\/.+\.jpg$/);

    const asked = JSON.parse(send.mock.calls[0][1].body);
    expect(asked).toMatchObject({ store: false, tool_choice: 'required' });
    expect(asked.input[0].content).toContain('No promises.');
  });

  it('does not ask again what an earlier run covered', async () => {
    repo.recentRuns.mockResolvedValue([run, { ...run, id: 'run-0', status: 'ready' }]);
    repo.artworksOf.mockResolvedValue([{ event_title: 'Petrol up' }, { event_title: 'Petrol up' }]);
    await job({ dryRun: false });
    expect(repo.artworksOf).toHaveBeenCalledWith(['run-0']);
    const { input } = JSON.parse(send.mock.calls[0][1].body);
    expect(input[1].content.match(/Petrol up/g)).toHaveLength(1);
  });

  it('records why a run failed, and still draws what an earlier one left', async () => {
    send.mockResolvedValue(new Response('down', { status: 500 }));
    repo.claimArtworks.mockResolvedValueOnce([artwork]);
    const { report } = await (await job({ dryRun: false })).json();
    expect(report).toMatchObject({ drawn: 1 });
    expect(report.problem).toMatch(/could not be looked up/);
    expect(repo.updateRun).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({ status: 'failed', error: expect.stringMatching(/looked up/) }),
    );
  });

  it('stops after a picture fails, and says so on that picture', async () => {
    repo.startRun.mockResolvedValue(null);
    repo.claimArtworks.mockResolvedValue([artwork, { ...artwork, id: 'b' }]);
    pictures.drawImage.mockRejectedValueOnce(new Error('secret detail'));
    const { report } = await (await job({ dryRun: false })).json();
    expect(report).toMatchObject({ started: null, drawn: 1, failed: 1 });
    expect(repo.claimArtworks).toHaveBeenCalledTimes(1);
    expect(repo.updateArtwork).toHaveBeenCalledWith(ID, {
      image_status: 'failed',
      image_error: 'The picture could not be drawn.',
    });
  });
});

describe('what the model found', () => {
  const opened = pagesOpened({ output: [{ action: { sources: [{ url: PAGE }] } }] });

  it('counts only with a page behind it that the search opened', () => {
    const made = event({ sources: [{ title: 'x', url: 'https://resbank.co.za/made-up' }] });
    expect(usableEvents({ events: [made, event(), null] }, opened)).toHaveLength(1);
    expect(usableEvents({ events: [event({ sources: [] })] }, opened)).toEqual([]);
    expect(usableEvents('nonsense', opened)).toEqual([]);
  });

  it('is not confirmed by another article at the same address', () => {
    const at = (url: string) => event({ sources: [{ title: 'x', url }] });
    const seen = pagesOpened({
      output: [{ action: { url: 'https://news.test/?p=1&utm_source=a' } }],
    });
    expect(usableEvents({ events: [at('https://news.test/?p=1')] }, seen)).toHaveLength(1);
    expect(usableEvents({ events: [at('https://news.test/?p=2')] }, seen)).toEqual([]);
  });

  it('is cleaned of citations and kept within each network’s limit', () => {
    const long = `${'A whole sentence. '.repeat(20)}`;
    const captions = { linkedin: `Up 3%. ([SARB](${PAGE}))`, instagram: 'Hi.', x: long };
    const [found] = usableEvents({ events: [event({ captions })] }, opened);
    expect(found.captions.linkedin).toBe('Up 3%.');
    expect(found.captions.x.length).toBeLessThanOrEqual(280);
    expect(found.captions.x).toMatch(/sentence\.$/);
    expect(found.headline).toBe('A little more room in the budget');
  });

  it('refuses a fortnight in which nothing could be confirmed', async () => {
    send.mockResolvedValue(answer([]));
    const res = await request(app, '/run', { method: 'POST' });
    expect(res.status).toBe(502);
    expect(repo.addArtworks).not.toHaveBeenCalled();
  });
});

describe('deciding on a draft', () => {
  const approval = { assetId: ID, headline: 'Calm', support: '', caption: 'Edited' };

  it('records the asset and the words it was approved with', async () => {
    const res = await request(app, `/${ID}/approve`, {
      method: 'POST',
      body: approval,
      user: 'ann',
    });
    expect(res.status).toBe(200);
    expect(repo.updateDraft).toHaveBeenCalledWith(
      ID,
      expect.objectContaining({
        status: 'approved',
        asset_id: ID,
        caption: 'Edited',
        reviewed_by: 'ann',
      }),
    );
  });

  it('agrees when it is asked again for the same picture, and not for another', async () => {
    repo.updateDraft.mockResolvedValue(null);
    repo.findArtwork.mockResolvedValue({ ...artwork, status: 'approved', asset_id: ID });
    const other = { ...approval, assetId: ID.replace(/1/g, '2') };
    const ask = (body: unknown) => request(app, `/${ID}/approve`, { method: 'POST', body });
    expect((await ask(approval)).status).toBe(200);
    expect((await ask(other)).status).toBe(404);
  });

  it('says so when somebody else decided first', async () => {
    repo.updateDraft.mockResolvedValue(null);
    for (const action of ['approve', 'discard', 'redraw']) {
      const res = await request(app, `/${ID}/${action}`, { method: 'POST', body: approval });
      expect(res.status, action).toBe(404);
    }
  });

  it('refuses an approval without a picture, and an id that is none', async () => {
    const without = { ...approval, assetId: undefined };
    expect((await request(app, `/${ID}/approve`, { method: 'POST', body: without })).status).toBe(
      400,
    );
    expect((await request(app, '/nope/discard', { method: 'POST' })).status).toBe(400);
  });
});

describe('the screen', () => {
  it('shows each run with its drafts, links that work and the next date', async () => {
    repo.lastReadyRun.mockResolvedValue({ ...run, started_at: '2999-01-01T00:00:00Z' });
    repo.artworksOf.mockResolvedValue([{ ...artwork, storage_path: 'a.jpg', status: 'draft' }]);
    const { data } = await (await request(app, '/')).json();
    expect(data.runs[0].artworks[0].image_url).toBe('signed:a.jpg');
    expect(data.schedule).toMatchObject({ enabled: true, nextRunAt: '2999-01-15T00:00:00.000Z' });
  });

  it('offers a picture whose last attempt died to a person', async () => {
    const drawing = { ...artwork, image_status: 'drawing', image_attempts: 3 };
    repo.artworksOf.mockResolvedValue([
      { ...drawing, image_claimed_at: '2026-01-01T00:00:00Z' },
      { ...drawing, image_claimed_at: new Date().toISOString() },
    ]);
    const { data } = await (await request(app, '/')).json();
    expect(data.runs[0].artworks.map((a: Artwork) => a.image_status)).toEqual([
      'failed',
      'drawing',
    ]);
  });

  it('has no next date while it is switched off', async () => {
    repo.readSwitch.mockResolvedValue(false);
    const res = await request(app, '/schedule', { method: 'PUT', body: { enabled: false } });
    expect((await res.json()).data.nextRunAt).toBeNull();
    expect(repo.writeSwitch).toHaveBeenCalledWith(false, expect.any(String));
  });

  it('refuses a second run beside one that is under way', async () => {
    repo.startRun.mockResolvedValue(null);
    expect((await request(app, '/run', { method: 'POST' })).status).toBe(409);
  });
});
