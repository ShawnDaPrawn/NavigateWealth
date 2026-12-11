/**
 * FNA Management View — the FNA card on a policy category tab, used by every
 * FNA type (it lives here for historical reasons).
 *
 * Sits on the category page under the policies, not on a page of its own: the
 * category shows its policies and its FNAs together, so there is no "All FNAs"
 * button to find. Lists every FNA of one type for the client, newest first,
 * with "Run new FNA" and "View". The rows come from the type's own API through
 * the FNA registry (`loadFNAs`), never from a hand-built URL. `highlightFnaId`
 * marks the FNA that was just published, which is where the wizard lands the
 * adviser.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { Eye, Loader2, Plus } from 'lucide-react';
import { DsButton, DsCount, DsPill, DsState, type DsTone } from '../../../layout/page';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { toast } from 'sonner';
import { cn } from '../../../../ui/utils';
import { formatDate as formatLocaleDate } from '../../../../../shared/formatting/format';

interface FNASummary {
  id: string;
  status: 'draft' | 'published' | 'archived';
  createdAt?: string;
  updatedAt?: string;
  publishedAt?: string;
  version?: string | number;
  createdBy?: string;
}

interface FNAManagementViewProps {
  clientName: string;
  /** The FNAs of this type for the client (FNAConfig.listForClient). */
  loadFNAs: () => Promise<Record<string, unknown>[]>;
  onCreateNew: () => void;
  onViewFNA: (fnaId: string) => void;
  /** The card's heading, e.g. "Retirement planning FNAs" or "Goals". */
  title: string;
  /** e.g. "Retirement FNA" — used in the empty state. */
  fnaName: string;
  /** One run when "FNA" is the wrong word, e.g. "goals analysis". Default "FNA". */
  itemNoun?: string;
  /** Several runs, e.g. "goals analyses". Default "FNAs". */
  itemNounPlural?: string;
  /** The FNA just published: highlighted and scrolled into view. */
  highlightFnaId?: string;
}

function toTime(value?: string): number {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(time) ? 0 : time;
}

export function FNAManagementView({
  clientName,
  loadFNAs: fetchFNAs,
  onCreateNew,
  onViewFNA,
  title,
  fnaName,
  itemNoun,
  itemNounPlural,
  highlightFnaId,
}: FNAManagementViewProps) {
  const item = itemNoun ?? 'FNA';
  const items = itemNounPlural ?? (itemNoun ? `${itemNoun}s` : 'FNAs');
  // "…your first Retirement FNA…", or "…your first goals analysis…".
  const runName = itemNoun ?? fnaName;
  const [fnas, setFnas] = useState<FNASummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const highlightedRow = useRef<HTMLTableRowElement | null>(null);
  // Loads once per mount (the caller remounts the view to refresh it), so an
  // inline `loadFNAs` from the caller never re-triggers the fetch.
  const fetchRef = useRef(fetchFNAs);
  fetchRef.current = fetchFNAs;

  const loadFNAs = useCallback(async (): Promise<void> => {
    try {
      setIsLoading(true);
      const fnaList = ((await fetchRef.current()) ?? []) as unknown as FNASummary[];
      setFnas(
        [...fnaList].sort(
          (a, b) => toTime(b.updatedAt ?? b.createdAt) - toTime(a.updatedAt ?? a.createdAt),
        ),
      );
    } catch (err) {
      console.error('Error loading FNAs:', err);
      toast.error(
        `Failed to load FNAs: ${err instanceof Error ? err.message : 'Unknown error occurred'}`,
      );
      setFnas([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFNAs();
  }, [loadFNAs]);

  useEffect(() => {
    if (!isLoading && highlightedRow.current) {
      highlightedRow.current.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    }
  }, [isLoading, highlightFnaId]);

  const STATUS: Record<string, { label: string; tone: DsTone }> = {
    published: { label: 'Published', tone: 'ok' },
    draft: { label: 'Draft', tone: 'warn' },
    archived: { label: 'Archived', tone: 'neutral' },
  };
  const statusPill = (status: string) => {
    const config = STATUS[status] ?? { label: status, tone: 'neutral' as const };
    return <DsPill tone={config.tone}>{config.label}</DsPill>;
  };

  /** dd MMM yyyy, HH:mm — two runs on one day are told apart by the time. */
  const formatDate = (dateString?: string): string => {
    if (!dateString || !toTime(dateString)) return '—';
    const date = formatLocaleDate(dateString, { day: '2-digit', month: 'short', year: 'numeric' });
    const time = new Date(dateString).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    });
    return `${date}, ${time}`;
  };

  return (
    <section className="ds-card overflow-hidden" aria-label={title}>
      <div className="ds-card-h">
        <h3 className="flex items-center gap-2">
          {title}
          {!isLoading && fnas.length > 0 && <DsCount>{fnas.length}</DsCount>}
        </h3>
        <DsButton size="sm" onClick={onCreateNew}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Run new {item}
        </DsButton>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-nw-text-3" aria-label="Loading" />
        </div>
      ) : fnas.length === 0 ? (
        <DsState title={`No ${items} yet`}>
          Run the first {runName} for {clientName || 'this client'} to see it here.
        </DsState>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-5">Version</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead>Published</TableHead>
                <TableHead>Created by</TableHead>
                <TableHead className="px-5 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fnas.map((fna) => {
                const isNew = fna.id === highlightFnaId;
                return (
                  <TableRow
                    key={fna.id}
                    ref={isNew ? highlightedRow : undefined}
                    data-highlighted={isNew || undefined}
                    className={cn(isNew && 'bg-nw-violet-50 hover:bg-nw-violet-50')}
                  >
                    <TableCell className="px-5 font-medium text-nw-ink">
                      <div className="flex items-center gap-2">
                        {fna.version ?? '—'}
                        {isNew && <DsPill tone="brand">Just published</DsPill>}
                      </div>
                    </TableCell>
                    <TableCell>{statusPill(fna.status)}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-nw-text-2">
                      {formatDate(fna.createdAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-nw-text-2">
                      {formatDate(fna.updatedAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-nw-text-2">
                      {formatDate(fna.publishedAt)}
                    </TableCell>
                    <TableCell className="text-sm text-nw-text-2">{fna.createdBy || '—'}</TableCell>
                    <TableCell className="px-5 text-right">
                      <DsButton
                        size="sm"
                        variant="ghost"
                        onClick={() => onViewFNA(fna.id)}
                        aria-label={`View ${item}${fna.version !== undefined ? ` version ${fna.version}` : ''}`}
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                        View
                      </DsButton>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
