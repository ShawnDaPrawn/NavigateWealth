/**
 * P7.1 — Org metrics service.
 *
 * Aggregates envelope and audit data to produce the org-wide health
 * view used by the admin dashboard. All reads are firm-scoped by the
 * caller; this service takes an optional firmId and silently filters.
 *
 * What it exposes:
 *   • Status counts (sent / viewed / partially_signed / completed /
 *     declined / expired / voided / drafts).
 *   • Funnel counts (sent → opened → first signature → completed), with
 *     per stage % conversion.
 *   • Average time-to-sign across completed envelopes, broken down by
 *     template (template_id → { count, avgMs }).
 *   • Stuck envelopes — sent ≥ 7 days ago and opened by nobody, limited
 *     to the top 10 oldest.
 *   • A moving-window throughput chart — completed per day over the
 *     last 30 days, suitable for a small sparkline.
 *
 * The service deliberately works directly off the KV store today so
 * the metrics dashboard ships without needing the Phase-0 Postgres
 * migration to land first. When that migration is complete the
 * aggregation will be swapped for indexed SQL without touching any
 * caller.
 */

import * as kv from './kv_store.tsx';
import { EsignKeys } from './esign-keys.ts';
import { mgetIdLists, mgetKeyed } from './kv-batch.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { whoSigns } from './esign-signer-guards.ts';
import type { EsignEnvelope, EsignSigner } from './esign-types.ts';
import { sastIsoDate } from '../../../shared/esign/fieldText.ts';

const log = createModuleLogger('esign-metrics');

const DAY_MS = 24 * 60 * 60 * 1000;

/** Envelopes sent this long ago and opened by nobody are "stuck". */
const STUCK_THRESHOLD_MS = 7 * DAY_MS;

export interface StatusCounts {
  draft: number;
  sent: number;
  viewed: number;
  partially_signed: number;
  completing: number;
  completed: number;
  declined: number;
  expired: number;
  voided: number;
  total: number;
}

export interface Funnel {
  sent: number;
  opened: number;
  /** Signed by at least one person. */
  started: number;
  completed: number;
  /** Sent → opened, opened → first signature, first signature → completed, in percent. */
  sentToOpenedPct: number;
  openedToStartedPct: number;
  startedToCompletedPct: number;
}

export interface TimeToSign {
  completedCount: number;
  averageMs: number | null;
  medianMs: number | null;
  /** `name` is missing for a template that no longer exists. */
  byTemplate: Array<{
    templateId: string | null;
    name?: string;
    count: number;
    averageMs: number;
  }>;
}

export interface StuckEnvelope {
  id: string;
  title: string;
  sent_at?: string;
  days_since_sent: number;
  signer_count: number;
  client_id?: string;
}

export interface ThroughputPoint {
  date: string; // yyyy-mm-dd
  completed: number;
}

export interface EsignMetrics {
  firm_id: string;
  generated_at: string;
  statusCounts: StatusCounts;
  funnel: Funnel;
  timeToSign: TimeToSign;
  stuckEnvelopes: StuckEnvelope[];
  throughput30d: ThroughputPoint[];
}

function isEnvelopeRecord(item: unknown): item is EsignEnvelope {
  return (
    !!item &&
    typeof item === 'object' &&
    !Array.isArray(item) &&
    typeof (item as { id?: unknown }).id === 'string' &&
    typeof (item as { status?: unknown }).status === 'string' &&
    typeof (item as { document_id?: unknown }).document_id === 'string'
  );
}

/**
 * Scan KV for every envelope belonging to a firm (or all firms when
 * `firmId === '__all__'`). Soft-deleted rows are excluded.
 */
async function listFirmEnvelopes(firmId: string): Promise<EsignEnvelope[]> {
  const all = await kv.getByPrefix(EsignKeys.PREFIX_ENVELOPE);
  return (all as unknown[])
    .filter(isEnvelopeRecord)
    .filter((e) => !e.deleted_at)
    .filter((e) => firmId === '__all__' || (e.firm_id || 'standalone') === firmId);
}

/**
 * Signers for each envelope, in the same order as `envelopes`.
 *
 * Both callers below used to read these inline: await the envelope's signer-id
 * list, then await each signer ONE AT A TIME in a nested `for` loop. That made
 * the cost strictly sequential in envelopes x signers — a hundred envelopes of
 * two signers was three hundred round trips in series, and the E-Signature
 * dashboard waited for all of them. Two batched reads replace the lot.
 */
async function loadSignersByEnvelope(envelopes: EsignEnvelope[]): Promise<EsignSigner[][]> {
  if (envelopes.length === 0) return [];

  const signerIdLists = await mgetIdLists(envelopes.map((e) => EsignKeys.envelopeSigners(e.id)));
  const signersById = await mgetKeyed<EsignSigner>(EsignKeys.PREFIX_SIGNER, signerIdLists.flat());

  return signerIdLists.map(
    (ids) => ids.map((id) => signersById.get(id)).filter(Boolean) as EsignSigner[],
  );
}

function pct(n: number, d: number): number {
  if (!d) return 0;
  return Math.round((n / d) * 1000) / 10;
}

/** With an even number of values the middle is between two of them. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : Math.round((sorted[half - 1] + sorted[half]) / 2);
}

/** Whoever signed or declined has opened it, also when that was not noted at the time. */
const wasOpened = (signers: EsignSigner[]) =>
  signers.some((s) => !!s.viewed_at || s.status === 'signed' || s.status === 'declined');

/**
 * Compute the dashboard metrics bundle for a firm. Expensive in the
 * KV-era (O(N) in envelopes); cheap with the Phase-0 indexed schema.
 */
export async function getEsignMetrics(firmId: string): Promise<EsignMetrics> {
  const startedAt = Date.now();
  const envelopes = await listFirmEnvelopes(firmId);

  // ── Status counts ────────────────────────────────────────────────
  const status: StatusCounts = {
    draft: 0,
    sent: 0,
    viewed: 0,
    partially_signed: 0,
    completing: 0,
    completed: 0,
    declined: 0,
    expired: 0,
    voided: 0,
    total: envelopes.length,
  };
  for (const e of envelopes) {
    const s = e.status as keyof StatusCounts;
    if (s in status) status[s] = (status[s] as number) + 1;
  }

  // ── Funnel: we count distinct envelopes reaching each stage ──────
  // `sent` = anything ever dispatched; `opened` = at least one signer
  // viewed; `started` = at least one has signed; `completed` = reached
  // the completed status. Each stage holds the ones after it.
  const funnelCounts = { sent: 0, opened: 0, started: 0, completed: 0 };
  const completedSigningDurationsMs: number[] = [];
  const timeByTemplate = new Map<string | null, { count: number; sumMs: number }>();
  const throughputBuckets = new Map<string, number>();

  // The last 30 South African days, today included.
  const now = new Date();
  for (let daysAgo = 29; daysAgo >= 0; daysAgo--) {
    throughputBuckets.set(sastIsoDate(new Date(now.getTime() - daysAgo * DAY_MS)), 0);
  }

  const stuckCandidates: Array<{ envelope: EsignEnvelope; signers: EsignSigner[] }> = [];

  const signersByEnvelope = await loadSignersByEnvelope(envelopes);

  for (const [index, envelope] of envelopes.entries()) {
    const signers = signersByEnvelope[index];

    const sentAt = (envelope as { sent_at?: string }).sent_at;
    if (sentAt || envelope.status !== 'draft') funnelCounts.sent += 1;

    const opened = wasOpened(signers);
    if (opened) funnelCounts.opened += 1;

    // Being asked already moves a signer past 'pending': counting that made
    // "started" the number sent, more than were ever opened.
    if (signers.some((s) => s.status === 'signed')) funnelCounts.started += 1;

    if (envelope.status === 'completed') {
      funnelCounts.completed += 1;

      // Time-to-sign from sent_at → completed_at.
      const completedAt = (envelope as { completed_at?: string }).completed_at;
      if (sentAt && completedAt) {
        const ms = new Date(completedAt).getTime() - new Date(sentAt).getTime();
        if (Number.isFinite(ms) && ms > 0) {
          completedSigningDurationsMs.push(ms);
          const tplId = (envelope as { template_id?: string | null }).template_id ?? null;
          const agg = timeByTemplate.get(tplId) || { count: 0, sumMs: 0 };
          agg.count += 1;
          agg.sumMs += ms;
          timeByTemplate.set(tplId, agg);
        }

        // 30-day throughput bucket.
        const day = sastIsoDate(new Date(completedAt));
        const onDay = throughputBuckets.get(day);
        if (onDay !== undefined) throughputBuckets.set(day, onDay + 1);
      }
    }

    // Stuck detection: sent ≥ 7d ago, nobody has viewed.
    if (sentAt && ['sent', 'viewed', 'partially_signed'].includes(envelope.status)) {
      const ageMs = now.getTime() - new Date(sentAt).getTime();
      if (ageMs >= STUCK_THRESHOLD_MS && !opened) {
        stuckCandidates.push({ envelope, signers });
      }
    }
  }

  const avgMs = completedSigningDurationsMs.length
    ? Math.round(
        completedSigningDurationsMs.reduce((a, b) => a + b, 0) / completedSigningDurationsMs.length,
      )
    : null;
  const medianMs = median(completedSigningDurationsMs);

  const templates = await mgetKeyed<{ name?: string }>(
    EsignKeys.PREFIX_TEMPLATE,
    [...timeByTemplate.keys()].filter((id) => id !== null),
  );
  const byTemplate = Array.from(timeByTemplate.entries())
    .map(([templateId, agg]) => ({
      templateId,
      name: templateId ? templates.get(templateId)?.name : undefined,
      count: agg.count,
      averageMs: Math.round(agg.sumMs / agg.count),
    }))
    .sort((a, b) => b.count - a.count);

  const stuckEnvelopes: StuckEnvelope[] = stuckCandidates
    .map(({ envelope, signers }) => {
      const sentAt = (envelope as { sent_at?: string }).sent_at;
      const days = sentAt ? Math.floor((now.getTime() - new Date(sentAt).getTime()) / DAY_MS) : 0;
      return {
        id: envelope.id,
        title: envelope.title,
        sent_at: sentAt,
        days_since_sent: days,
        signer_count: whoSigns(signers).length,
        client_id: envelope.client_id,
      };
    })
    .sort((a, b) => b.days_since_sent - a.days_since_sent)
    .slice(0, 10);

  const throughput30d: ThroughputPoint[] = Array.from(throughputBuckets.entries())
    .map(([date, completed]) => ({ date, completed }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));

  const funnel: Funnel = {
    sent: funnelCounts.sent,
    opened: funnelCounts.opened,
    started: funnelCounts.started,
    completed: funnelCounts.completed,
    sentToOpenedPct: pct(funnelCounts.opened, funnelCounts.sent),
    openedToStartedPct: pct(funnelCounts.started, funnelCounts.opened),
    startedToCompletedPct: pct(funnelCounts.completed, funnelCounts.started),
  };

  const durationMs = Date.now() - startedAt;
  log.info(`Metrics computed for firm ${firmId} in ${durationMs}ms (N=${envelopes.length})`);

  return {
    firm_id: firmId,
    generated_at: new Date().toISOString(),
    statusCounts: status,
    funnel,
    timeToSign: {
      completedCount: completedSigningDurationsMs.length,
      averageMs: avgMs,
      medianMs,
      byTemplate,
    },
    stuckEnvelopes,
    throughput30d,
  };
}

/**
 * Scheduler callback: returns the id list of currently stuck envelopes
 * for a firm (used by P7.2 alerts). Keeps the threshold consistent
 * with the metrics view.
 */
export async function findStuckEnvelopes(
  firmId: string,
): Promise<Array<{ envelope: EsignEnvelope; days: number }>> {
  const envelopes = await listFirmEnvelopes(firmId);
  const now = Date.now();

  // Age and status rule an envelope out without reading anything, so narrow
  // first and only load signers for what is left — then load those together
  // rather than one signer at a time inside the loop.
  const candidates = envelopes
    .map((envelope) => {
      const sentAt = (envelope as { sent_at?: string }).sent_at;
      if (!['sent', 'viewed', 'partially_signed'].includes(envelope.status) || !sentAt) return null;
      const ageMs = now - new Date(sentAt).getTime();
      if (ageMs < STUCK_THRESHOLD_MS) return null;
      return { envelope, ageMs };
    })
    .filter(Boolean) as Array<{ envelope: EsignEnvelope; ageMs: number }>;

  const signersByCandidate = await loadSignersByEnvelope(candidates.map((c) => c.envelope));

  return candidates
    .filter((_, index) => !wasOpened(signersByCandidate[index]))
    .map(({ envelope, ageMs }) => ({
      envelope,
      days: Math.floor(ageMs / DAY_MS),
    }));
}
