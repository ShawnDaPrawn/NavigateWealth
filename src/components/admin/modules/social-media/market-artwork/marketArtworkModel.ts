/** Market artwork: the runs as the events a person decides on. */
import type { MarketArtwork, MarketArtworkRun } from './marketArtworkApi';

/** The order the channels are shown in. */
const CHANNELS: MarketArtwork['channel'][] = ['linkedin', 'instagram', 'x'];

export type EventState = 'drawing' | 'waiting' | 'saved' | 'discarded';

export interface ArtworkEvent {
  /** Stays the same while its pictures are drawn and decided on. */
  key: string;
  title: string;
  summary: string;
  sources: MarketArtwork['sources'];
  periodTo: string;
  state: EventState;
  artworks: MarketArtwork[];
}

/** Tried three times in all; after that only a person has it drawn again. */
export const MAX_ATTEMPTS = 3;

export const isDraft = (artwork: MarketArtwork) => artwork.status === 'draft';
export const isBeingDrawn = (artwork: MarketArtwork) =>
  isDraft(artwork) && (artwork.image_status === 'pending' || artwork.image_status === 'drawing');
/** A draft that will be drawn without anybody asking. */
export const isToBeDrawn = (artwork: MarketArtwork) =>
  isBeingDrawn(artwork) ||
  (isDraft(artwork) && artwork.image_status === 'failed' && artwork.image_attempts < MAX_ATTEMPTS);

function stateOf(artworks: MarketArtwork[]): EventState {
  const drafts = artworks.filter(isDraft);
  if (drafts.length === 0) {
    return artworks.some((artwork) => artwork.status === 'approved') ? 'saved' : 'discarded';
  }
  return drafts.some((artwork) => artwork.image_status === 'ready') || !drafts.some(isToBeDrawn)
    ? 'waiting'
    : 'drawing';
}

/** Newest run first, its events in the order they were found. */
export function eventsOf(runs: MarketArtworkRun[]): ArtworkEvent[] {
  return runs.flatMap((run) => {
    const byEvent = new Map<number, MarketArtwork[]>();
    for (const artwork of run.artworks) {
      byEvent.set(artwork.event_no, [...(byEvent.get(artwork.event_no) ?? []), artwork]);
    }
    return [...byEvent.entries()]
      .sort(([a], [b]) => a - b)
      .map(([no, artworks]) => ({
        key: `${run.id}-${no}`,
        title: artworks[0].event_title,
        summary: artworks[0].event_summary,
        sources: artworks[0].sources,
        periodTo: run.period_to,
        state: stateOf(artworks),
        artworks: [...artworks].sort(
          (a, b) => CHANNELS.indexOf(a.channel) - CHANNELS.indexOf(b.channel),
        ),
      }));
  });
}

/** Events with a picture that somebody has to look at. */
export const countWaiting = (runs: MarketArtworkRun[]) =>
  eventsOf(runs).filter((event) => event.state === 'waiting').length;
