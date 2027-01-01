/**
 * Market artwork: a fortnight's market events turned into pictures with words,
 * each a draft until a person approves it.
 *
 * A run is more work than one request has time for, so it is done in two parts
 * that can each be picked up again: the events are looked up and written down
 * first, and the pictures are then drawn a few at a time by whoever asks next,
 * the hourly job or the open screen.
 */
import { APIError, NotFoundError } from '../error.middleware.ts';
import { createModuleLogger } from '../stderr-logger.ts';
import { getErrMsg } from '../shared-logger-utils.ts';
import { socialImageSize } from '../../../../shared/social/imageFormats.ts';
import {
  addArtworks,
  artworksOf,
  claimArtworks,
  countToDraw,
  findArtwork,
  lastReadyRun,
  readSwitch,
  recentRuns,
  runsToShow,
  startRun,
  updateArtwork,
  updateDraft,
  updateRun,
  writeSwitch,
} from '../repositories/social-artwork-repository.ts';
import { getSettings } from './social-assets-service.ts';
import { researchMarketEvents } from './social-artwork-research.ts';
import {
  ARTWORK_CHANNELS,
  type Artwork,
  type ArtworkRun,
  type DrawReport,
} from './social-artwork-types.ts';
import { drawImage } from './social-image-client.ts';
import {
  buildBrandedImagePrompt,
  ensureImageBucket,
  signImages,
  uploadImageToStorage,
} from './social-media-ai-images.ts';

const log = createModuleLogger('social-artwork');

export const EVERY_DAYS = 14;
/** Drawn at the same time; OpenAI limits pictures per minute. */
const AT_ONCE = 3;
/** No picture is begun after this: a request ends at 150 seconds and one takes up to 40. */
const DRAW_UNTIL_MS = 95_000;
const RUNS_SHOWN = 6;

/** Look up the events for a run that has been started, and write them down. */
async function research(run: ArtworkRun): Promise<void> {
  try {
    const [settings, runs] = await Promise.all([getSettings(), recentRuns(4)]);
    const earlier = await artworksOf(runs.filter((r) => r.id !== run.id).map((r) => r.id));
    const found = await researchMarketEvents({
      from: run.period_from,
      to: run.period_to,
      covered: [...new Set(earlier.map((artwork) => artwork.event_title))],
      styleGuide: settings.style_guide,
      complianceRules: settings.compliance_rules,
    });
    await addArtworks(
      found.events.flatMap((event, index) =>
        ARTWORK_CHANNELS.map((channel) => ({
          run_id: run.id,
          event_no: index + 1,
          event_title: event.title,
          event_summary: event.summary,
          sources: event.sources,
          channel,
          headline: event.headline,
          support: event.support,
          caption: event.captions[channel],
          alt_text: event.altText,
          image_brief: event.imageBrief,
        })),
      ),
    );
    await updateRun(run.id, {
      status: 'ready',
      summary: found.summary,
      model: found.model,
      finished_at: new Date().toISOString(),
    });
    log.success('Market artwork written', { runId: run.id, events: found.events.length });
  } catch (error) {
    await updateRun(run.id, {
      status: 'failed',
      error: error instanceof APIError ? error.message : 'The run could not be finished.',
      finished_at: new Date().toISOString(),
    });
    throw error;
  }
}

async function drawOne(artwork: Artwork): Promise<boolean> {
  try {
    const prompt = await buildBrandedImagePrompt({
      platform: artwork.channel,
      subject: artwork.image_brief,
      style: 'editorial',
      spaceForHeadline: true,
    });
    const picture = await drawImage(prompt, socialImageSize(artwork.channel));
    // A new name each time: a browser keeps showing the picture it knows.
    const path = `market-artwork/${artwork.run_id}/${artwork.id}-${Date.now()}.${picture.extension}`;
    await uploadImageToStorage(picture, path);
    await updateArtwork(artwork.id, {
      image_status: 'ready',
      image_error: null,
      storage_path: path,
    });
    return true;
  } catch (error) {
    log.error('A market picture was not drawn', error, {
      artworkId: artwork.id,
      reason: getErrMsg(error),
    });
    await updateArtwork(artwork.id, {
      image_status: 'failed',
      image_error: error instanceof APIError ? error.message : 'The picture could not be drawn.',
    });
    return false;
  }
}

/** Draw waiting pictures until there are none, or until `until`. */
export async function drawWaiting(until: number, rounds = Infinity): Promise<DrawReport> {
  const report: DrawReport = { drawn: 0, failed: 0, left: 0 };
  for (let round = 0; round < rounds && Date.now() < until; round += 1) {
    const claimed = await claimArtworks(AT_ONCE);
    if (claimed.length === 0) break;
    if (round === 0) await ensureImageBucket();
    const outcomes = await Promise.all(claimed.map(drawOne));
    report.drawn += outcomes.filter(Boolean).length;
    report.failed += outcomes.filter((drawn) => !drawn).length;
    // One that failed is not tried again at once: the cause is mostly still there.
    if (outcomes.includes(false)) break;
  }
  report.left = await countToDraw();
  return report;
}

/** The hourly job: start a run when one is due, and draw what waits. */
export async function runFortnightly(options: { dryRun: boolean }) {
  const began = Date.now();
  if (options.dryRun) {
    const { enabled, nextRunAt } = await schedule();
    return { dryRun: true, enabled, nextRunAt, left: await countToDraw() };
  }
  const run = await startRun('scheduled', null, EVERY_DAYS);
  let problem: string | undefined;
  if (run) {
    try {
      await research(run);
    } catch (error) {
      // Recorded on the run. Pictures of an earlier run may still be waiting.
      problem = getErrMsg(error);
    }
  }
  const drawing = await drawWaiting(began + DRAW_UNTIL_MS);
  return { dryRun: false, started: run?.id ?? null, problem, ...drawing };
}

/** A person asks for a run now. Its pictures are drawn by `drawNext`. */
export async function startNow(userId: string): Promise<void> {
  const run = await startRun('manual', userId, EVERY_DAYS);
  if (!run) {
    throw new APIError('A run is already under way.', 409, 'ARTWORK_RUN_UNDER_WAY');
  }
  await research(run);
}

/** One round of pictures, for the screen that shows them appear. */
export const drawNext = () => drawWaiting(Date.now() + 1000, 1);

async function schedule() {
  const [enabled, last] = await Promise.all([readSwitch(), lastReadyRun()]);
  const due = last ? new Date(last.started_at).getTime() + EVERY_DAYS * 86_400_000 : Date.now();
  return {
    enabled,
    everyDays: EVERY_DAYS,
    nextRunAt: enabled ? new Date(Math.max(due, Date.now())).toISOString() : null,
  };
}

/**
 * A picture whose caller died on the last attempt is left at 'drawing', and no
 * one takes it again. The screen has to offer it to a person.
 */
function givenUp(artwork: Artwork): boolean {
  return (
    artwork.image_status === 'drawing' &&
    artwork.image_attempts >= 3 &&
    Date.now() - new Date(artwork.image_claimed_at ?? 0).getTime() > 10 * 60_000
  );
}

/** What the screen shows: the schedule, and the last runs with their drafts. */
export async function overview() {
  const runs = await runsToShow(RUNS_SHOWN);
  const [plan, artworks] = await Promise.all([schedule(), artworksOf(runs.map((r) => r.id))]);
  const links = await signImages(
    artworks.flatMap((a) => (a.storage_path && a.status !== 'discarded' ? [a.storage_path] : [])),
  );
  return {
    schedule: plan,
    runs: runs.map((run) => ({
      ...run,
      artworks: artworks
        .filter((artwork) => artwork.run_id === run.id)
        .map((artwork) => ({
          ...artwork,
          image_status: givenUp(artwork) ? ('failed' as const) : artwork.image_status,
          image_url: artwork.storage_path ? (links.get(artwork.storage_path) ?? null) : null,
        })),
    })),
  };
}

export async function setEnabled(enabled: boolean, userId: string) {
  await writeSwitch(enabled, userId);
  log.info('Market artwork switched', { enabled, userId });
  return schedule();
}

const notADraft = () =>
  new NotFoundError('This artwork is not waiting any more. Reload to see what was decided.');

export interface Approval {
  assetId: string;
  headline: string;
  support: string;
  caption: string;
}

/**
 * The finished picture is on the shelf: record that, and the words it went with.
 * Asked twice for the same one, because the first answer was lost, it agrees.
 */
export async function approve(id: string, approval: Approval, userId: string): Promise<Artwork> {
  const artwork = await updateDraft(id, {
    status: 'approved',
    asset_id: approval.assetId,
    headline: approval.headline,
    support: approval.support,
    caption: approval.caption,
    reviewed_by: userId,
    reviewed_at: new Date().toISOString(),
  });
  if (artwork) return artwork;
  const decided = await findArtwork(id);
  if (decided?.status === 'approved' && decided.asset_id === approval.assetId) return decided;
  throw notADraft();
}

export async function discard(id: string, userId: string): Promise<Artwork> {
  const artwork = await updateDraft(id, {
    status: 'discarded',
    reviewed_by: userId,
    reviewed_at: new Date().toISOString(),
  });
  if (!artwork) throw notADraft();
  return artwork;
}

/** Have a draft's picture drawn anew. `drawNext` or the job then draws it. */
export async function redraw(id: string): Promise<Artwork> {
  const artwork = await updateDraft(id, {
    image_status: 'pending',
    image_attempts: 0,
    image_error: null,
  });
  if (!artwork) throw notADraft();
  return artwork;
}
