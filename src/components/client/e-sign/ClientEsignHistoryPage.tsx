/**
 * Client portal — the documents sent to this client for signature: what waits
 * for them, with where to sign, and what they have signed, with their copy.
 *
 * The practice's own drafts are not theirs to see; the server leaves them out
 * (`esign-client-envelope-view.ts`), and so does this page for a staff member
 * looking at their own portal.
 */

import { useMemo, useState } from 'react';
import { AlertCircle, FileText, PenLine, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../auth/AuthContext';
import { PortalPageHeader } from '../../portal/PortalPageHeader';
import { signaturesWaiting, signedCopyToken } from '../../portal/home/homeSignatures';
import { WaitingCard } from '../../portal/home/WaitingCard';
import { Button } from '../../ui/button';
import { BrandSectionLoader } from '../../ui/brand-loader';
import { Card, CardContent } from '../../ui/card';
import { Input } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '../../ui/table';

import {
  useClientEnvelopes,
  esignApi,
  EnvelopeManagementTableRow,
  EnvelopeDetailsDialog,
} from '../../admin/modules/esign';
import type { EsignEnvelope, EnvelopeStatus } from '../../admin/modules/esign';
import { useSearchInputAutofillGuard } from '@/shared/forms/useSearchInputAutofillGuard';
import { getUserErrorMessage } from '@/utils/errorUtils';

const NONE: EsignEnvelope[] = [];

/** Same grouping as Client Management E‑Sign tab ([EsignTab.tsx](client-management/components/EsignTab.tsx)) */
type StatusFilter = 'all' | 'pending' | 'completed' | 'rejected' | 'expired' | 'voided';

const STATUS_FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All Statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'expired', label: 'Expired' },
  { value: 'voided', label: 'Voided' },
];

const STATUS_FILTER_MAP: Record<StatusFilter, EnvelopeStatus[] | null> = {
  all: null,
  pending: ['sent', 'viewed', 'partially_signed', 'completing'],
  completed: ['completed'],
  rejected: ['rejected', 'declined'],
  expired: ['expired'],
  voided: ['voided'],
};

export function ClientEsignHistoryPage() {
  const { user } = useAuth();
  const searchInputGuard = useSearchInputAutofillGuard({ id: 'client-esign-history-search' });
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedEnvelope, setSelectedEnvelope] = useState<EsignEnvelope | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);

  const cid = user?.id ?? '';
  const loadEnvelopes = Boolean(user?.id);
  const { data, isLoading: loading, isError, refetch } = useClientEnvelopes(cid, loadEnvelopes);
  const sent = data ?? NONE;
  const envelopes = useMemo(() => sent.filter((e) => e.status !== 'draft'), [sent]);
  const waiting = signaturesWaiting(envelopes);

  const filteredEnvelopes = useMemo(() => {
    let result = envelopes;
    const allowed = STATUS_FILTER_MAP[statusFilter];
    if (allowed) {
      result = result.filter((e) => allowed.includes(e.status as EnvelopeStatus));
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter((e) => e.title.toLowerCase().includes(q));
    }
    return result;
  }, [envelopes, statusFilter, searchQuery]);

  const isFiltered = statusFilter !== 'all' || searchQuery.trim().length > 0;

  /** The client's own signed copy, or nothing while there is none to fetch. */
  const downloadOf = (envelope: EsignEnvelope | null) => {
    const token = envelope && signedCopyToken(envelope);
    if (!token) return undefined;
    return async () => {
      try {
        await esignApi.downloadSignedCopy(token, envelope.title);
      } catch (err) {
        toast.error('Your signed copy could not be downloaded', {
          description: getUserErrorMessage(err),
        });
      }
    };
  };

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
  };

  if (!user?.id) {
    return (
      <div className="min-h-full">
        <PortalPageHeader
          title="E‑Signatures"
          subtitle="Documents sent to you for electronic signature"
          icon={PenLine}
          compact
        />
        <div className="mx-auto max-w-[1264px] px-4 sm:px-8 py-12 text-center text-muted-foreground text-sm">
          Sign in to view your envelopes.
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-full">
        <PortalPageHeader
          title="E‑Signatures"
          subtitle="Documents sent to you for electronic signature"
          icon={PenLine}
          compact
        />
        <div className="mx-auto max-w-[1264px] px-4 sm:px-8 py-10">
          <BrandSectionLoader title="Loading your e-signatures" />
        </div>
      </div>
    );
  }

  // What was read before stays when only a refresh of it fails.
  if (isError && !data) {
    return (
      <div className="min-h-full">
        <PortalPageHeader
          title="E‑Signatures"
          subtitle="Documents sent to you for electronic signature"
          icon={PenLine}
          compact
        />
        <div className="mx-auto max-w-[1264px] px-4 sm:px-8 py-8">
          <Card>
            <CardContent className="pt-10 pb-10 text-center space-y-3">
              <AlertCircle className="h-10 w-10 text-red-500 mx-auto" />
              <h3 className="font-semibold">Your documents could not be loaded</h3>
              <p className="text-sm text-muted-foreground">
                We could not reach them just now. Nothing has been lost. Try again in a moment.
              </p>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Try again
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const count = (filter: StatusFilter) =>
    envelopes.filter((e) => STATUS_FILTER_MAP[filter]?.includes(e.status)).length;
  const stats = {
    total: envelopes.length,
    pending: count('pending'),
    completed: count('completed'),
  };

  return (
    <div className="min-h-full">
      <PortalPageHeader
        title="E‑Signatures"
        subtitle="Documents your adviser sends for electronic signature appear here."
        icon={PenLine}
        compact
      />

      <div className="mx-auto max-w-[1264px] px-4 sm:px-8 py-6 lg:py-8 space-y-6">
        {waiting.length > 0 && <WaitingCard items={waiting} />}

        {/* Summary — align with branded portal density */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-50">
                  <FileText className="h-4 w-4 text-blue-600" />
                </div>
                <div>
                  <p className="text-xl font-bold leading-none">{stats.total}</p>
                  <p className="text-xs text-muted-foreground mt-1">Total</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-amber-50">
                  <PenLine className="h-4 w-4 text-amber-600" />
                </div>
                <div>
                  <p className="text-xl font-bold leading-none">{stats.pending}</p>
                  <p className="text-xs text-muted-foreground mt-1">Pending</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-green-50">
                  <FileText className="h-4 w-4 text-green-600" />
                </div>
                <div>
                  <p className="text-xl font-bold leading-none">{stats.completed}</p>
                  <p className="text-xs text-muted-foreground mt-1">Completed</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-600" aria-live="polite">
            Showing {filteredEnvelopes.length} of {envelopes.length} documents
          </p>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => refetch()}
            className="text-gray-500 hover:text-gray-900"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="sr-only md:not-sr-only md:ml-2">Refresh</span>
          </Button>
        </div>

        {envelopes.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 max-w-xs min-w-[200px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                {...searchInputGuard}
                placeholder="Search by title..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
                >
                  Clear
                </button>
              )}
            </div>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
              <SelectTrigger aria-label="Status" className="w-[180px] h-9">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_FILTER_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isFiltered && (
              <Button variant="ghost" size="sm" className="h-9 px-2 text-xs" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {envelopes.length === 0 ? (
          <Card className="border-gray-200 shadow-sm">
            <CardContent className="py-14 text-center max-w-lg mx-auto">
              <PenLine className="h-14 w-14 text-purple-600/40 mx-auto mb-4" />
              <h2 className="text-lg font-semibold text-gray-900">Nothing to sign yet</h2>
              <p className="text-sm text-muted-foreground mt-2">
                When your adviser sends PDFs for electronic signature, they will appear in this
                list. You’ll also receive email links when it’s your turn to sign.
              </p>
            </CardContent>
          </Card>
        ) : filteredEnvelopes.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Search className="h-10 w-10 text-muted-foreground/30 mx-auto mb-3" />
              <p className="font-medium text-sm">No documents match your filters</p>
              <Button variant="outline" size="sm" className="mt-4" onClick={clearFilters}>
                Clear filters
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4 whitespace-nowrap">Document</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Progress</TableHead>
                    <TableHead>Signers</TableHead>
                    <TableHead>Expiry</TableHead>
                    <TableHead className="text-right pr-4">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEnvelopes.map((envelope) => (
                    <EnvelopeManagementTableRow
                      key={envelope.id}
                      envelope={envelope}
                      portalReadOnly
                      onRowClick={() => {
                        setSelectedEnvelope(envelope);
                        setDetailsDialogOpen(true);
                      }}
                      onView={() => {
                        setSelectedEnvelope(envelope);
                        setDetailsDialogOpen(true);
                      }}
                      onDownload={downloadOf(envelope)}
                    />
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        <EnvelopeDetailsDialog
          open={detailsDialogOpen}
          readOnly
          onOpenChange={setDetailsDialogOpen}
          envelope={selectedEnvelope}
          onDownloadDocument={downloadOf(selectedEnvelope)}
        />
      </div>
    </div>
  );
}

export default ClientEsignHistoryPage;
