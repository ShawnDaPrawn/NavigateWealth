/** Market artwork: what `/social-artwork` answers (server: social-artwork-types.ts). */
import { api } from '../../../../../utils/api';
import type { ChannelAssetChannel } from '../types';

export interface MarketArtwork {
  id: string;
  event_no: number;
  event_title: string;
  event_summary: string;
  sources: Array<{ title: string; url: string }>;
  channel: ChannelAssetChannel;
  headline: string;
  support: string;
  caption: string;
  alt_text: string;
  image_status: 'pending' | 'drawing' | 'ready' | 'failed';
  image_attempts: number;
  image_error: string | null;
  image_url: string | null;
  status: 'draft' | 'approved' | 'discarded';
}

export interface MarketArtworkRun {
  id: string;
  status: 'researching' | 'ready' | 'failed';
  period_from: string;
  period_to: string;
  error: string | null;
  artworks: MarketArtwork[];
}

export interface MarketArtworkOverview {
  schedule: { enabled: boolean; everyDays: number; nextRunAt: string | null };
  runs: MarketArtworkRun[];
}

export interface ArtworkApproval {
  assetId: string;
  headline: string;
  support: string;
  caption: string;
}

const BASE = '/social-artwork';
/** Each of these starts paid work or records a decision, so none is sent twice. */
const once = { retryTransientFailures: false };

export const marketArtworkApi = {
  async overview(): Promise<MarketArtworkOverview> {
    return (await api.get<{ data: MarketArtworkOverview }>(BASE)).data;
  },
  async setEnabled(enabled: boolean): Promise<void> {
    await api.put(`${BASE}/schedule`, { enabled });
  },
  /** Look up events now. Takes up to a minute and a half. */
  async run(): Promise<void> {
    await api.post(`${BASE}/run`, {}, once);
  },
  /** Draw the next few waiting pictures. */
  async draw(): Promise<{ drawn: number; failed: number; left: number }> {
    const res = await api.post<{ data: { drawn: number; failed: number; left: number } }>(
      `${BASE}/draw`,
      {},
      once,
    );
    return res.data;
  },
  async redraw(id: string): Promise<void> {
    await api.post(`${BASE}/${id}/redraw`, {}, once);
  },
  async approve(id: string, approval: ArtworkApproval): Promise<void> {
    await api.post(`${BASE}/${id}/approve`, approval, once);
  },
  async discard(id: string): Promise<void> {
    await api.post(`${BASE}/${id}/discard`, {}, once);
  },
};
