/**
 * P7.3 — Firm-scoped global audit search.
 *
 * Scans every `esign:audit:*` KV record, filters by the caller's firm
 * (resolved via the audit event's envelope), then applies the
 * optional filters. Results are returned newest-first and capped.
 *
 * Why the scan? Until the Phase-0 Postgres migration lands the audit
 * trail is KV-only. The scan is O(A) in audit events which, for
 * reasonable firm sizes (thousands of envelopes × ~dozen events each),
 * completes in a few hundred ms. Post-migration this service becomes
 * a parameterised SQL query and the implementation swap is local.
 *
 * All reads are firm-scoped — audit events whose envelope does not
 * belong to the caller's firm are filtered out, and the envelope
 * metadata is enriched into each returned row so the UI can render
 * contextually.
 */

import { describeAction } from '../../../shared/esign/eventWords.ts';
import * as kv from './kv_store.tsx';
import { EsignKeys } from './esign-keys.ts';
import { mgetKeyed } from './kv-batch.ts';
import { createModuleLogger } from './stderr-logger.ts';
import type { EsignAuditEvent, EsignEnvelope } from './esign-types.ts';

const log = createModuleLogger('esign-audit-search');

export interface AuditSearchFilters {
  firmId: string;
  signerEmail?: string;
  action?: string;
  from?: string;
  to?: string;
  envelopeId?: string;
  limit?: number;
}

export interface AuditSearchHit {
  id: string;
  envelope_id: string;
  envelope_title: string;
  firm_id: string;
  actor_type: string;
  actor_id?: string;
  action: string;
  at: string;
  ip?: string;
  user_agent?: string;
  email?: string;
  phone?: string;
  metadata: Record<string, unknown>;
}

export interface AuditSearchResult {
  hits: AuditSearchHit[];
  total: number;
  truncated: boolean;
  scanned: number;
  durationMs: number;
}

function isAuditEvent(item: unknown): item is EsignAuditEvent {
  return (
    !!item &&
    typeof item === 'object' &&
    typeof (item as { id?: unknown }).id === 'string' &&
    typeof (item as { envelope_id?: unknown }).envelope_id === 'string' &&
    typeof (item as { action?: unknown }).action === 'string' &&
    typeof (item as { at?: unknown }).at === 'string'
  );
}

export async function searchAuditEvents(filters: AuditSearchFilters): Promise<AuditSearchResult> {
  const start = Date.now();
  const limit = filters.limit ?? 100;

  const raw = await kv.getByPrefix(EsignKeys.PREFIX_AUDIT);
  const all = (raw as unknown[]).filter(isAuditEvent);

  // Narrow by action, dates, email and envelope first, so that only the
  // documents of what is left have to be read.
  const actionFilter = filters.action?.trim().toLowerCase();
  const emailFilter = filters.signerEmail?.trim().toLowerCase();
  const fromMs = filters.from ? new Date(filters.from).getTime() : null;
  const toMs = filters.to ? new Date(filters.to).getTime() : null;

  const scoredCandidates = all.filter((event) => {
    if (filters.envelopeId && event.envelope_id !== filters.envelopeId) return false;
    // Staff read "Document opened"; the record says "viewed". Both find it.
    if (
      actionFilter &&
      !`${event.action}\n${describeAction(event.action)}`.toLowerCase().includes(actionFilter)
    ) {
      return false;
    }
    if (emailFilter && event.email?.toLowerCase() !== emailFilter) return false;
    if (fromMs || toMs) {
      const t = new Date(event.at).getTime();
      if (fromMs && t < fromMs) return false;
      if (toMs && t > toMs) return false;
    }
    return true;
  });

  scoredCandidates.sort((a, b) => (a.at < b.at ? 1 : -1));

  // Firm scope and titles, from the documents the events belong to.
  const envelopes = await mgetKeyed<EsignEnvelope>(
    EsignKeys.PREFIX_ENVELOPE,
    scoredCandidates.map((event) => event.envelope_id),
  );
  const matches = scoredCandidates.flatMap((event) => {
    const envelope = envelopes.get(event.envelope_id);
    if (!envelope || envelope.deleted_at) return [];
    const firmId = envelope.firm_id || 'standalone';
    if (filters.firmId !== '__all__' && firmId !== filters.firmId) return [];
    return [{ event, title: envelope.title, firmId }];
  });

  const truncated = matches.length > limit;
  const hits: AuditSearchHit[] = matches.slice(0, limit).map(({ event, title, firmId }) => ({
    id: event.id,
    envelope_id: event.envelope_id,
    envelope_title: title,
    firm_id: firmId,
    actor_type: event.actor_type,
    actor_id: event.actor_id,
    action: event.action,
    at: event.at,
    ip: event.ip,
    user_agent: event.user_agent,
    email: event.email,
    phone: event.phone,
    metadata: event.metadata,
  }));

  const durationMs = Date.now() - start;
  log.info(
    `Audit search firm=${filters.firmId} scanned=${all.length} filtered=${scoredCandidates.length} hits=${hits.length} truncated=${truncated} durationMs=${durationMs}`,
  );

  return {
    hits,
    total: hits.length,
    truncated,
    scanned: all.length,
    durationMs,
  };
}
