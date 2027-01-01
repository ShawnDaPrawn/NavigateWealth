/**
 * Market artwork: what a run finds and makes. The browser reads these shapes too
 * (`market-artwork/types.ts`), so a change here is a change there.
 */
export const ARTWORK_CHANNELS = ['linkedin', 'instagram', 'x'] as const;
export type ArtworkChannel = (typeof ARTWORK_CHANNELS)[number];

export interface ArtworkSource {
  title: string;
  url: string;
}

export interface ArtworkRun {
  id: string;
  trigger: 'scheduled' | 'manual';
  status: 'researching' | 'ready' | 'failed';
  period_from: string;
  period_to: string;
  summary: string | null;
  error: string | null;
  model: string | null;
  requested_by: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface Artwork {
  id: string;
  run_id: string;
  event_no: number;
  event_title: string;
  event_summary: string;
  sources: ArtworkSource[];
  channel: ArtworkChannel;
  headline: string;
  support: string;
  caption: string;
  alt_text: string;
  image_brief: string;
  image_status: 'pending' | 'drawing' | 'ready' | 'failed';
  image_attempts: number;
  image_claimed_at: string | null;
  image_error: string | null;
  storage_path: string | null;
  status: 'draft' | 'approved' | 'discarded';
  asset_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

/** An event as the research returns it, checked. */
export interface MarketEvent {
  title: string;
  summary: string;
  sources: ArtworkSource[];
  headline: string;
  support: string;
  imageBrief: string;
  altText: string;
  captions: Record<ArtworkChannel, string>;
}

export interface DrawReport {
  drawn: number;
  failed: number;
  /** Drafts still without a picture that will be tried again. */
  left: number;
}
