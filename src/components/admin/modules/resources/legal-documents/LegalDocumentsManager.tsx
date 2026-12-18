/**
 * Legal documents workspace.
 *
 * WHAT THIS FILE IS NOW
 * ---------------------
 * It was 1,556 lines holding the entire workspace: date and version helpers,
 * three badges, a version list, an audit trail, a 560-line draft editor, the
 * per-document shell, and this top-level page. Every one of those was already a
 * self-contained function with its own props — they simply shared a file.
 *
 * What stays here is the page itself: the document list, the selection, and the
 * migration summary across all of them.
 */

import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Card, CardContent, CardHeader } from '../../../../ui/card';

import { Skeleton } from '../../../../ui/skeleton';
import {
  DsButton,
  DsChipSelect,
  ErrorState,
  Notice,
  useBreadcrumbTrail,
} from '../../../layout/page';
import { BackLink } from '../components/BackLink';
import { toast } from 'sonner';
import { resourcesApi } from '../api';
import { LEGAL_SECTION_LABELS } from '../legal-constants';
import { LEGAL_MIGRATION_PRIORITY_SLUGS } from '../../../../../shared/legal-documents-registry';
import type {
  LegalDocumentDefinitionResponse,
  LegalDocumentMigrationBatchResponse,
} from '../types';
import { resourceKeys } from '../hooks/queryKeys';
import { DetailShell } from './DetailShell';
import { SeedLegalDocuments } from './SeedLegalDocuments';
import { documentStatus, formatDay } from './legalDocumentHelpers';

/** Address key for the open legal document (?legalDoc=<slug>). */
const LEGAL_DOC_PARAM = 'legalDoc';

const STATUS_TONE: Record<ReturnType<typeof documentStatus>, string> = {
  Published: 'ok',
  'Published · unpublished changes': 'warn',
  'Not published': '',
  Archived: '',
};

export default function LegalDocumentsManager() {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedSlug = searchParams.get(LEGAL_DOC_PARAM);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [show, setShow] = useState<'all' | 'attention'>('all');
  const queryClient = useQueryClient();

  const setSelectedSlug = (slug: string | null) => {
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (slug) params.set(LEGAL_DOC_PARAM, slug);
      else {
        params.delete(LEGAL_DOC_PARAM);
        params.delete('legalView');
      }
      return params;
    });
  };

  const listQuery = useQuery({
    queryKey: resourceKeys.legalDocuments(),
    queryFn: () => resourcesApi.getLegalDocuments(),
    staleTime: 5 * 60 * 1000,
  });

  const openTitle = selectedSlug
    ? (listQuery.data?.find((doc) => doc.slug === selectedSlug)?.title ?? 'Legal document')
    : null;
  useBreadcrumbTrail(
    openTitle
      ? [{ label: 'Legal', onClick: () => setSelectedSlug(null) }, { label: openTitle }]
      : [{ label: 'Legal' }],
  );

  const detailQuery = useQuery({
    queryKey: selectedSlug
      ? resourceKeys.legalDocument(selectedSlug)
      : resourceKeys.legalDocument('unselected'),
    queryFn: () => resourcesApi.getLegalDocument(selectedSlug!),
    enabled: Boolean(selectedSlug),
    staleTime: 5 * 60 * 1000,
  });

  const groupedDocuments = useMemo(() => {
    const term = search.trim().toLowerCase();
    const docs = (listQuery.data || []).filter(
      (doc) =>
        (groupFilter === 'all' || doc.section === groupFilter) &&
        (show === 'all' || documentStatus(doc) !== 'Published') &&
        (!term ||
          doc.title.toLowerCase().includes(term) ||
          (doc.description || '').toLowerCase().includes(term)),
    );
    return docs.reduce<Record<string, LegalDocumentDefinitionResponse[]>>((acc, doc) => {
      const key = doc.section;
      acc[key] = acc[key] || [];
      acc[key].push(doc);
      return acc;
    }, {});
  }, [listQuery.data, search, groupFilter, show]);

  const sections = useMemo(
    () => [...new Set((listQuery.data || []).map((doc) => doc.section))],
    [listQuery.data],
  );

  const migrationSummary = useMemo(() => {
    const docs = listQuery.data || [];
    const total = docs.length;
    const migrated = docs.filter((doc) => doc.renderMode === 'versioned_document').length;
    const draftReady = docs.filter(
      (doc) => doc.renderMode === 'legacy_resource' && doc.currentDraftVersionId,
    ).length;
    const legacyOnly = total - migrated - draftReady;
    const priorityTotal = docs.filter((doc) =>
      LEGAL_MIGRATION_PRIORITY_SLUGS.includes(doc.slug),
    ).length;
    const priorityOutstanding = docs.filter(
      (doc) =>
        LEGAL_MIGRATION_PRIORITY_SLUGS.includes(doc.slug) &&
        doc.renderMode === 'legacy_resource' &&
        !doc.currentDraftVersionId,
    ).length;

    return {
      total,
      migrated,
      draftReady,
      legacyOnly,
      priorityTotal,
      priorityOutstanding,
    };
  }, [listQuery.data]);

  const migratePriorityMutation = useMutation({
    mutationFn: async (): Promise<LegalDocumentMigrationBatchResponse> =>
      resourcesApi.migratePriorityLegalDocuments(),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: resourceKeys.legalDocuments() }),
        selectedSlug
          ? queryClient.invalidateQueries({ queryKey: resourceKeys.legalDocument(selectedSlug) })
          : Promise.resolve(),
      ]);

      if (result.failed.length > 0) {
        toast.error('Priority migration finished with some failures', {
          description: `${result.migrated.length} migrated, ${result.skipped.length} skipped, ${result.failed.length} failed.`,
        });
        return;
      }

      toast.success('Priority migration drafts prepared', {
        description: `${result.migrated.length} migrated, ${result.skipped.length} skipped.`,
      });
    },
    onError: (error: unknown) => {
      const message =
        error instanceof Error ? error.message : 'Failed to prepare priority migration drafts';
      toast.error('Could not run priority migration', { description: message });
    },
  });

  const sectionLabel = (section: string) =>
    LEGAL_SECTION_LABELS[section as keyof typeof LEGAL_SECTION_LABELS] || section;

  // --- A legal document is a page of its own ---
  if (selectedSlug) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink label="Back to legal" onClick={() => setSelectedSlug(null)} />
        {detailQuery.isLoading ? (
          <Card>
            <CardHeader className="space-y-3">
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-4 w-96" />
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-36 w-full" />
            </CardContent>
          </Card>
        ) : detailQuery.data ? (
          <DetailShell
            detail={detailQuery.data}
            sectionLabel={sectionLabel(detailQuery.data.definition.section)}
          />
        ) : (
          (() => {
            const detailError = detailQuery.error as
              (Error & { statusCode?: number; status?: number }) | null;
            const notFound =
              !detailError ||
              detailError.statusCode === 404 ||
              detailError.status === 404 ||
              /not found/i.test(detailError.message);
            return notFound ? (
              <ErrorState
                title="Legal document not found"
                description="It may have been removed, or the link is out of date. Go back to the list of legal documents."
                onRetry={() => void detailQuery.refetch()}
              />
            ) : (
              <ErrorState
                title="Unable to load this legal document"
                onRetry={() => void detailQuery.refetch()}
                details={detailError.message}
              />
            );
          })()
        )}
      </div>
    );
  }

  const groups = Object.entries(groupedDocuments);
  const all = listQuery.data || [];
  const publishedCount = all.filter((doc) => doc.status === 'published').length;
  const oldFormat = migrationSummary.total - migrationSummary.migrated;
  // Drafts can be prepared in one go only for the priority documents that have none yet.
  const canPrepare = migrationSummary.priorityOutstanding > 0;

  return (
    <div className="flex flex-col gap-5">
      {/* The move to versioned documents: one line while any are left, nothing after. */}
      {oldFormat > 0 && (
        <Notice
          title={`${oldFormat} of ${migrationSummary.total} documents still use the old format.`}
          action={
            canPrepare ? (
              <DsButton
                size="sm"
                onClick={() => migratePriorityMutation.mutate()}
                disabled={migratePriorityMutation.isPending}
              >
                {migratePriorityMutation.isPending ? 'Preparing' : 'Prepare priority drafts'}
              </DsButton>
            ) : undefined
          }
        >
          {migrationSummary.draftReady > 0
            ? `${migrationSummary.draftReady} ${migrationSummary.draftReady === 1 ? 'has' : 'have'} a draft ready to check and publish. `
            : ''}
          Open one to write its first versioned draft
          {canPrepare
            ? `, or prepare drafts for the ${migrationSummary.priorityOutstanding} most important at once.`
            : '.'}
        </Notice>
      )}

      <section className="ds-card overflow-hidden" aria-label="Legal documents">
        <div className="ds-toolbar flex-wrap">
          <input
            type="search"
            className="ds-input h-11 w-full sm:h-[38px] sm:w-auto sm:min-w-[260px]"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search legal documents…"
            aria-label="Search legal documents"
          />
          {(
            [
              ['all', 'All'],
              ['attention', 'Needs attention'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={show === value}
              className={`ds-chip min-h-[44px] sm:min-h-0 ${show === value ? 'on' : ''}`}
              onClick={() => setShow(value)}
            >
              {label}
            </button>
          ))}
          <DsChipSelect
            label="Group"
            anyLabel="All groups"
            value={groupFilter}
            options={sections.map((section) => ({ value: section, label: sectionLabel(section) }))}
            onChange={setGroupFilter}
          />
          <span className="grow" />
          {listQuery.data && (
            <span className="ds-meta">
              {publishedCount} of {all.length} published
            </span>
          )}
          <SeedLegalDocuments />
        </div>

        {listQuery.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        ) : listQuery.isError ? (
          <div className="p-4">
            <ErrorState
              title="Unable to load legal documents"
              onRetry={() => void listQuery.refetch()}
              details={(listQuery.error as Error | null)?.message}
            />
          </div>
        ) : groups.length === 0 ? (
          <div className="ds-card-b text-center">
            <span className="ds-meta">No legal documents match your search.</span>
          </div>
        ) : (
          groups.map(([section, docs]) => (
            <div key={section} role="group" aria-label={sectionLabel(section)}>
              <h2 className="border-y border-nw-line-soft bg-nw-paper-3 px-[18px] py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-nw-text-3 first:border-t-0">
                {sectionLabel(section)}
              </h2>
              <ul>
                {docs.map((doc) => (
                  <li key={doc.slug} className="ds-todo-row flex-wrap sm:flex-nowrap">
                    <div className="min-w-0 grow basis-full sm:basis-0">
                      <b className="block truncate text-[13.5px] font-medium text-nw-ink">
                        {doc.title}
                      </b>
                      <span className="ds-meta block truncate">
                        {doc.description || 'No description'}
                      </span>
                    </div>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={`ds-pill ${STATUS_TONE[documentStatus(doc)]}`}>
                        {documentStatus(doc)}
                      </span>
                      {doc.renderMode === 'legacy_resource' && (
                        <span className="ds-pill">
                          {doc.currentDraftVersionId ? 'Old format · draft ready' : 'Old format'}
                        </span>
                      )}
                    </span>
                    <span className="ds-meta whitespace-nowrap sm:w-[8.5rem] sm:text-right">
                      Updated {formatDay(doc.updatedAt)}
                    </span>
                    <DsButton
                      size="sm"
                      className="max-sm:min-h-[44px]"
                      onClick={() => setSelectedSlug(doc.slug)}
                      aria-label={`Open ${doc.title}`}
                    >
                      Open
                    </DsButton>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
