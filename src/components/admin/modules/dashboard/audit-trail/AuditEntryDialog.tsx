/**
 * One audit entry in full: who, when, what it touched, and the request that
 * made it. Read-only; an entry cannot be changed.
 */

import type { ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { DsPill } from '../../../layout/page';
import type { AdminAuditEntry } from '../types';
import {
  actorLines,
  categoryLabel,
  formatAuditDateTime,
  humanise,
  metadataRows,
  SEVERITY_LABEL,
  SEVERITY_TONE,
} from './auditTrail';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-0.5 py-2 sm:grid-cols-[9rem_1fr] sm:gap-3">
      <dt className="ds-lbl">{label}</dt>
      <dd className="min-w-0 text-sm break-words text-nw-ink">{children}</dd>
    </div>
  );
}

export function AuditEntryDialog({
  entry,
  onClose,
}: {
  entry: AdminAuditEntry | null;
  onClose: () => void;
}) {
  const who = entry ? actorLines(entry) : null;
  const details = entry ? metadataRows(entry.metadata) : [];

  return (
    <Dialog open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {entry && who && (
          <>
            <DialogHeader>
              <DialogTitle className="leading-snug">{entry.summary}</DialogTitle>
              <DialogDescription>{formatAuditDateTime(entry.timestamp)}</DialogDescription>
            </DialogHeader>

            <dl className="divide-y divide-nw-line-2">
              <Row label="Who">
                {who.primary}
                <span className="ds-meta block">{who.secondary}</span>
              </Row>
              <Row label="Category">{categoryLabel(entry.category)}</Row>
              <Row label="Severity">
                <DsPill tone={SEVERITY_TONE[entry.severity]}>
                  {SEVERITY_LABEL[entry.severity] ?? entry.severity}
                </DsPill>
              </Row>
              <Row label="Action">
                <span className="font-mono text-[13px]">{entry.action}</span>
              </Row>
              {entry.entityType && (
                <Row label="Record">
                  {humanise(entry.entityType)}
                  {entry.entityId && (
                    <span className="ds-meta block font-mono break-all">{entry.entityId}</span>
                  )}
                </Row>
              )}
              {details.map((detail) => (
                <Row key={detail.label} label={detail.label}>
                  <span className="whitespace-pre-wrap">{detail.value}</span>
                </Row>
              ))}
              {entry.route && (
                <Row label="Request">
                  <span className="font-mono text-[13px] break-all">{entry.route}</span>
                </Row>
              )}
              {entry.requestId && (
                <Row label="Request ID">
                  <span className="font-mono text-[13px] break-all">{entry.requestId}</span>
                </Row>
              )}
              <Row label="Account ID">
                <span className="font-mono text-[13px] break-all">{entry.actorId}</span>
              </Row>
            </dl>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
