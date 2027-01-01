import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Filter, RefreshCw, Search, SearchX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { cn } from '../../../ui/utils';
import { useSearchInputAutofillGuard } from '../../../../shared/forms/useSearchInputAutofillGuard';
import { MAX_EVENT_SEARCH_MATCHES } from '../../../../shared/quality/issueEventSearch';
import {
  QUALITY_ISSUE_PRIORITIES,
  QUALITY_ISSUE_SOURCES,
} from '../../../../shared/quality/qualityIssues';
import { pendingCountsKeys, qualityIssueKeys } from '../../../../utils/queryKeys';
import {
  createQualityIssueRemediationTask,
  fetchQualityIssuesSnapshot,
  runQualityIssueAutomation,
  updateQualityIssueWorkflow,
} from './api';
import { useCurrentUserPermissions } from '../personnel/shell';
import { useIssueEventSearch, useIssueOverview } from './hooks';
import {
  issueViewConfig,
  mergeWorkflowIntoSnapshot,
  pluralize,
  priorityLabels,
  sourceLabels,
} from './issuePresentation';
import {
  countIssuesBy,
  countIssueViews,
  filterIssues,
  hasActiveIssueFilters,
  ISSUE_VIEWS,
  matchesIssueView,
  sortIssuesByUrgency,
  summarizeIssueEscalations,
  type IssueFilters,
  type IssueView,
} from './issueViews';
import { AttentionBanner, IssueViewTabs, ReportFreshness } from './components/IssueOverview';
import { IssueDetailSheet } from './components/IssueDetailSheet';
import { InboundFiltersPage } from './components/InboundFiltersPage';
import {
  ErrorState,
  Notice,
  PageHeader,
  useBreadcrumbTrail,
  useRecordInUrl,
  useUrlState,
} from '../../layout/page';
import { IssueTable } from './components/IssueTable';
import { IssuesSkeleton } from './components/IssuesSkeleton';
import type {
  QualityIssue,
  QualityIssuePriority,
  QualityIssueSnapshot,
  QualityIssueSource,
  QualityIssueWorkflowUpdate,
} from './types';

const ISSUES_PAGES = ['list', 'filters'] as const;
type IssuesPage = (typeof ISSUES_PAGES)[number];
const SOURCE_FILTERS = ['all', ...QUALITY_ISSUE_SOURCES] as const;
const PRIORITY_FILTERS = ['all', ...QUALITY_ISSUE_PRIORITIES] as const;

export function IssuesModule() {
  const queryClient = useQueryClient();
  const { canDo } = useCurrentUserPermissions();
  const [snapshot, setSnapshot] = useState<QualityIssueSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The view and the open issue are in the address (?view=overdue&issue=…).
  const [view, setView] = useUrlState<IssueView>('view', 'unresolved', ISSUE_VIEWS);
  // The Filters page is in the address too (?page=filters), so it can be linked to.
  const [page, setPage] = useUrlState<IssuesPage>('page', 'list', ISSUES_PAGES);
  // Source and priority are in the address too; search stays on the page.
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useUrlState<'all' | QualityIssueSource>(
    'source',
    'all',
    SOURCE_FILTERS,
  );
  const [priorityFilter, setPriorityFilter] = useUrlState<'all' | QualityIssuePriority>(
    'priority',
    'all',
    PRIORITY_FILTERS,
  );
  const [, setSearchParams] = useSearchParams();
  const filters: IssueFilters = useMemo(
    () => ({ search, source: sourceFilter, priority: priorityFilter }),
    [search, sourceFilter, priorityFilter],
  );
  // One address change for both URL filters (two setters in one event would
  // each start from the same address).
  const clearFilters = () => {
    setSearch('');
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        params.delete('source');
        params.delete('priority');
        return params;
      },
      { replace: true },
    );
  };
  const [selectedFingerprint, setSelectedFingerprint] = useState<string | null>(null);
  const [isRunningAutomation, setIsRunningAutomation] = useState(false);
  const searchInputGuard = useSearchInputAutofillGuard({ id: 'issues-module-search' });
  // How often each issue has happened lately. A separate request: the list
  // does not wait for it, and shows no activity column entries if it fails.
  const { data: overview } = useIssueOverview(!!snapshot);
  // The search box also searches the events of every issue, on the server.
  const eventSearch = useIssueEventSearch(search);
  const eventMatches = eventSearch.matches;

  async function loadIssues() {
    try {
      setIsLoading(true);
      setError(null);
      setSnapshot(await fetchQualityIssuesSnapshot());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load quality issues.');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void loadIssues();
  }, []);

  /** The Refresh button: the list, and the event figures beside it. */
  function refreshEverything() {
    void loadIssues();
    void queryClient.invalidateQueries({ queryKey: qualityIssueKeys.all });
  }

  const issues = useMemo(() => snapshot?.issues ?? [], [snapshot]);
  const viewCounts = useMemo(() => countIssueViews(issues), [issues]);
  const escalations = useMemo(() => summarizeIssueEscalations(issues), [issues]);
  const issuesInView = useMemo(
    () => issues.filter((issue) => matchesIssueView(issue, view)),
    [issues, view],
  );
  const visibleIssues = useMemo(
    () => sortIssuesByUrgency(filterIssues(issuesInView, filters, undefined, eventMatches)),
    [filters, issuesInView, eventMatches],
  );
  const sourceCounts = useMemo(
    () => countIssuesBy(filterIssues(issuesInView, filters, 'source', eventMatches), 'source'),
    [filters, issuesInView, eventMatches],
  );
  const priorityCounts = useMemo(
    () => countIssuesBy(filterIssues(issuesInView, filters, 'priority', eventMatches), 'priority'),
    [filters, issuesInView, eventMatches],
  );
  const selectedIssue = useMemo(
    () => issues.find((issue) => issue.fingerprint === selectedFingerprint) ?? null,
    [issues, selectedFingerprint],
  );
  const filtersActive = hasActiveIssueFilters(filters);

  // Top-bar breadcrumb: Issue Manager / <view>.
  const viewLabel = issueViewConfig[view].label;
  useBreadcrumbTrail(
    page === 'filters'
      ? [{ label: 'Filters' }]
      : selectedIssue
        ? // As on the board: the view stays the last step, and leads back to it.
          [{ label: viewLabel, onClick: () => setSelectedFingerprint(null) }]
        : [{ label: viewLabel }],
  );

  useRecordInUrl('issue', selectedIssue ? selectedIssue.fingerprint : null, {
    ready: !!snapshot,
    openFromUrl: (fingerprint) => {
      if (!snapshot) return 'waiting';
      if (!issues.some((issue) => issue.fingerprint === fingerprint)) {
        toast.error('Issue not found');
        return 'missing';
      }
      setSelectedFingerprint(fingerprint);
      return 'opened';
    },
    closeFromUrl: (previousId) => {
      setSelectedFingerprint((current) => (current === previousId ? null : current));
    },
  });

  /** From one issue to another. An issue trimmed from the list cannot be opened. */
  function openIssue(fingerprint: string) {
    if (issues.some((issue) => issue.fingerprint === fingerprint)) {
      setSelectedFingerprint(fingerprint);
    } else {
      toast.error('That issue is no longer in the list');
    }
  }

  /**
   * The open issue was merged into `primary`: show that one, and read the
   * list again so the merged issue leaves it and the counts are added up.
   */
  function handleMerged(primary: string) {
    setSelectedFingerprint(primary);
    void loadIssues();
  }

  async function refreshPendingCounts() {
    await queryClient.invalidateQueries({ queryKey: pendingCountsKeys.all });
  }

  async function handleSaveWorkflow(update: QualityIssueWorkflowUpdate) {
    try {
      const workflow = await updateQualityIssueWorkflow(update);
      setSnapshot((current) => mergeWorkflowIntoSnapshot(current, workflow));
      await refreshPendingCounts();
      toast.success('Issue updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update issue');
    }
  }

  async function handleCreateTask(issue: QualityIssue) {
    try {
      const result = await createQualityIssueRemediationTask(issue);
      setSnapshot((current) => mergeWorkflowIntoSnapshot(current, result.workflow));
      await refreshPendingCounts();
      toast.success('Remediation task created');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create remediation task');
    }
  }

  async function handleRunAutomation() {
    try {
      setIsRunningAutomation(true);
      const result = await runQualityIssueAutomation();
      setSnapshot(result.snapshot);
      await refreshPendingCounts();
      const created = result.automation.tasksCreated;
      toast.success(
        created > 0
          ? `Created ${pluralize(created, 'remediation task')}`
          : 'Every flagged issue already has a task',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create remediation tasks');
    } finally {
      setIsRunningAutomation(false);
    }
  }

  if (isLoading && !snapshot) {
    return <IssuesSkeleton />;
  }

  const viewConfig = issueViewConfig[view];

  // An open issue is a page of its own.
  if (selectedIssue) {
    return (
      <div className="ds-page">
        <IssueDetailSheet
          issue={selectedIssue}
          culprit={overview?.[selectedIssue.fingerprint]?.culprit}
          issues={issues}
          overview={overview}
          onClose={() => setSelectedFingerprint(null)}
          onOpenIssue={openIssue}
          onMerged={handleMerged}
          onUnmerged={() => void loadIssues()}
          onSave={handleSaveWorkflow}
          onCreateTask={canDo('tasks', 'create') ? handleCreateTask : undefined}
        />
      </div>
    );
  }

  if (page === 'filters') {
    return <InboundFiltersPage onClose={() => setPage('list')} />;
  }

  return (
    <div className="min-h-screen bg-gray-50/30 pb-10">
      <div className="ds-page">
        <PageHeader
          title="Issue Manager"
          description={
            <>
              Errors and failed checks across the platform, and who is fixing them.
              {snapshot ? <ReportFreshness snapshot={snapshot} /> : null}
            </>
          }
          actions={
            <>
              <Button variant="outline" onClick={() => setPage('filters')}>
                <Filter className="h-4 w-4" aria-hidden="true" />
                Filters
              </Button>
              <Button variant="outline" onClick={refreshEverything} disabled={isLoading}>
                <RefreshCw
                  className={cn('h-4 w-4', isLoading && 'animate-spin')}
                  aria-hidden="true"
                />
                Refresh
              </Button>
            </>
          }
        />

        {error && !snapshot ? (
          <ErrorState
            title="Couldn't load issues"
            details={error}
            onRetry={() => void loadIssues()}
          />
        ) : error ? (
          <Notice
            kind="error"
            title="Couldn't refresh issues."
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadIssues()}
                disabled={isLoading}
              >
                Try again
              </Button>
            }
          >
            Showing the last list that loaded.
          </Notice>
        ) : null}

        {snapshot ? (
          <>
            <IssueViewTabs counts={viewCounts} activeView={view} onSelect={setView} />

            <AttentionBanner
              summary={escalations}
              isRunning={isRunningAutomation}
              onCreateTasks={() => void handleRunAutomation()}
            />

            <section
              aria-labelledby="issue-list-heading"
              className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm"
            >
              <div className="flex flex-col gap-3 border-b border-gray-100 px-6 py-4 xl:flex-row xl:items-center xl:justify-between">
                <h2 id="issue-list-heading" className="text-base font-semibold text-gray-900">
                  {viewConfig.listTitle}
                  <span className="ml-2 text-sm font-normal text-gray-500">
                    {filtersActive
                      ? `${visibleIssues.length} of ${issuesInView.length}`
                      : issuesInView.length}
                  </span>
                </h2>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative sm:w-72">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400"
                      aria-hidden="true"
                    />
                    <Input
                      {...searchInputGuard}
                      aria-label="Search issues and their events"
                      placeholder="Search issues and events…"
                      value={filters.search}
                      onChange={(event) => setSearch(event.target.value)}
                      className="pl-9"
                    />
                  </div>
                  <Select
                    value={filters.source}
                    onValueChange={(value) => setSourceFilter(value as 'all' | QualityIssueSource)}
                  >
                    <SelectTrigger className="sm:w-44" aria-label="Filter by source">
                      <SelectValue>
                        {filters.source === 'all' ? 'All sources' : sourceLabels[filters.source]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All sources</SelectItem>
                      {QUALITY_ISSUE_SOURCES.map((source) => (
                        <SelectItem key={source} value={source}>
                          {sourceLabels[source]}
                          <span className="text-gray-400 tabular-nums">
                            {sourceCounts[source] ?? 0}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={filters.priority}
                    onValueChange={(value) =>
                      setPriorityFilter(value as 'all' | QualityIssuePriority)
                    }
                  >
                    <SelectTrigger className="sm:w-40" aria-label="Filter by priority">
                      <SelectValue>
                        {filters.priority === 'all'
                          ? 'All priorities'
                          : priorityLabels[filters.priority]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All priorities</SelectItem>
                      {QUALITY_ISSUE_PRIORITIES.map((priority) => (
                        <SelectItem key={priority} value={priority}>
                          {priorityLabels[priority]}
                          <span className="text-gray-400 tabular-nums">
                            {priorityCounts[priority] ?? 0}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {filtersActive ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={clearFilters}
                      className="text-gray-600"
                    >
                      Clear filters
                    </Button>
                  ) : null}
                </div>
              </div>

              {eventSearch.isSearching || eventSearch.isError || eventSearch.truncated ? (
                <p
                  role="status"
                  className="border-b border-gray-100 px-6 py-2 text-xs text-gray-600"
                >
                  {eventSearch.isSearching
                    ? 'Searching events…'
                    : eventSearch.isError
                      ? 'The events could not be searched. These are the issues whose own text matches.'
                      : `This search matches more issues than one search can show. The ${MAX_EVENT_SEARCH_MATCHES} with the newest matching events are included; add a word to narrow it.`}
                </p>
              ) : null}

              {visibleIssues.length > 0 ? (
                <IssueTable
                  issues={visibleIssues}
                  overview={overview}
                  eventMatches={eventMatches}
                  onSelect={setSelectedFingerprint}
                />
              ) : eventSearch.isSearching ? null : (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  {filtersActive ? (
                    <>
                      <SearchX className="h-10 w-10 text-gray-300" aria-hidden="true" />
                      <h3 className="mt-4 text-base font-semibold text-gray-900">
                        {eventSearch.truncated
                          ? 'No issue shown here matches'
                          : 'No issues match your filters'}
                      </h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {eventSearch.truncated ? (
                          'An older issue in this view may still match: the search was cut short. Add a word to narrow it.'
                        ) : (
                          <>
                            Try a different search, or clear the filters to see every{' '}
                            {viewConfig.label.toLowerCase()} issue.
                          </>
                        )}
                      </p>
                      <Button variant="outline" size="sm" className="mt-4" onClick={clearFilters}>
                        Clear filters
                      </Button>
                    </>
                  ) : (
                    <>
                      <CheckCircle2
                        className={cn(
                          'h-10 w-10',
                          view === 'resolved' ? 'text-gray-300' : 'text-emerald-500',
                        )}
                        aria-hidden="true"
                      />
                      <h3 className="mt-4 text-base font-semibold text-gray-900">
                        {viewConfig.emptyTitle}
                      </h3>
                      <p className="mt-1 max-w-md text-sm text-muted-foreground">
                        {viewConfig.emptyText}
                      </p>
                    </>
                  )}
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

export default IssuesModule;
