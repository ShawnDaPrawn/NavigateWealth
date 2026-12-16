/**
 * To-Do (Task Management) Module
 * Kanban board with Supabase backend. A task opens as a page of its own,
 * kept in the address (?task=<id>, or ?task=new for a new task).
 * Navigate Wealth Admin Dashboard
 */

import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { DragDropContext } from '@hello-pangea/dnd';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Tabs, TabsContent } from '../../../ui/tabs';
import {
  DsButton,
  DsPage,
  PageHeader,
  NavTabsList,
  NavTabsTrigger,
  ErrorState,
  useBreadcrumbTrail,
  useRecordInUrl,
  useUrlState,
} from '../../layout/page';
import { ClearFiltersButton, FilterChip, FilterStatCard } from '../../layout/page/FilterControls';
import { useTasks, useTaskBoard, useTaskPeople } from './hooks';
import { getOwnerWorkload, TASK_VIEWS } from './taskOwnership';
import { TaskViews } from './components/TaskViews';
import { TaskAlerts } from './components/TaskAlerts';
import { useStartTask } from './hooks/useStartTask';
import { SkillsLibrary } from './components/SkillsLibrary';
import { RenewalAlertScanner } from './components/RenewalAlertScanner';
import { TaskColumn } from './components/TaskColumn';
import { TaskPage } from './components/TaskPage';
import { ArchivedTasksView } from './components/ArchivedTasksView';
import { TaskBoardBodySkeleton } from './components/TasksSkeleton';
import { BOARD_COLUMNS, STATUS_DISPLAY_LABELS } from './constants';
import { WAITING_STATUSES } from './types';
import { useTaskToday } from './hooks/useTaskToday';
import { WaitingTasks } from './components/WaitingTasks';
import { useCurrentUserPermissions } from '../personnel';

const TASK_TABS = ['board', 'skills', 'renewals', 'archived'] as const;
/** The board's status filter: a stat card or the Status chip sets it. */
const BOARD_STATES = [...BOARD_COLUMNS, ...WAITING_STATUSES];
const TASK_STATUS_FILTERS = ['all', 'open', ...BOARD_STATES, 'follow_up'] as const;
type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number];

/** The address names a new task with this id. */
const NEW_TASK = 'new';

export function TaskManagementModule() {
  const { data: tasks = [], isLoading, error, refetch } = useTasks();
  const directory = useTaskPeople();
  const selfId = directory.data?.selfId;
  const owners = useMemo(
    () => getOwnerWorkload(tasks, directory.data?.people),
    [tasks, directory.data],
  );
  const [scope, setScope] = useUrlState('scope', 'all', [
    ...TASK_VIEWS.map((view) => view.value),
    ...Array.from(owners.keys(), (id) => 'owner-' + id),
  ]);
  const [, setSearchParams] = useSearchParams();
  const { canDo } = useCurrentUserPermissions();
  const start = useStartTask();

  const canCreate = canDo('tasks', 'create');
  const canEditTask = canDo('tasks', 'edit');
  const canDeleteTask = canDo('tasks', 'delete');
  // The renewal scan makes tasks and lists clients by name.
  const canScanRenewals = canCreate && canDo('clients', 'view');

  const {
    filters,
    setFilters,
    isModalOpen,
    selectedTask,
    modalMode,
    tasksByStatus,
    canReorder,
    handleDragEnd,
    handleCreateTask,
    handleEditTask,
    handleViewTask,
    handleCloseModal: close,
  } = useTaskBoard(tasks, scope, selfId);

  const handleCloseModal = () => {
    if (!start.isPending) start.reset();
    close();
  };

  // The tabs and the status filter share the address
  // (?tab=archived, ?status=open).
  const [urlTab, setTab] = useUrlState('tab', 'board', TASK_TABS, { clears: ['skill'] });
  // Renewals is shown only to staff who may run the scan.
  const tab = urlTab === 'renewals' && !canScanRenewals ? 'board' : urlTab;
  const [statusFilter, setStatusFilter] = useUrlState<TaskStatusFilter>(
    'status',
    'all',
    TASK_STATUS_FILTERS,
  );
  const today = useTaskToday();
  const visibleColumns = BOARD_COLUMNS.filter(
    (status) =>
      statusFilter === 'all' ||
      statusFilter === status ||
      (statusFilter === 'open' && status !== 'completed'),
  );
  const archivedTasks = useMemo(() => tasks.filter((t) => t.status === 'archived'), [tasks]);

  // The open task (or the new-task page) lives in the address. The
  // Dashboard's "Due today" links here with ?module=tasks&task=<id>.
  const openRecordId = isModalOpen ? (selectedTask ? selectedTask.id : NEW_TASK) : null;
  useRecordInUrl('task', openRecordId, {
    // While the list fails to load the address keeps the task; it opens once
    // Try again succeeds (the error state, not "Task not found", explains).
    ready: !isLoading && !error,
    openFromUrl: (id) => {
      if (isLoading || error) return 'waiting';
      if (id === NEW_TASK) {
        if (!canCreate) return 'missing';
        handleCreateTask();
        return 'opened';
      }
      const task = tasks.find((t) => t.id === id);
      if (!task) {
        toast.error('Task not found');
        return 'missing';
      }
      handleViewTask(task);
      return 'opened';
    },
    closeFromUrl: () => handleCloseModal(),
  });

  // Top-bar breadcrumb: Work / To-Do / Board (/ Task), or / New task.
  const tabLabel = { archived: 'Archived', board: 'Board', skills: 'Skills', renewals: 'Renewals' }[
    tab
  ];
  useBreadcrumbTrail(
    isModalOpen
      ? selectedTask
        ? [
            {
              label: selectedTask.status === 'archived' ? 'Archived' : 'Board',
              onClick: handleCloseModal,
            },
            { label: 'Task' },
          ]
        : [{ label: 'New task' }]
      : [{ label: tabLabel }],
  );

  if (isModalOpen) {
    return (
      <TaskPage
        key={selectedTask?.id || NEW_TASK}
        onClose={handleCloseModal}
        task={selectedTask}
        boardStart={start}
        mode={modalMode}
        backLabel={
          !selectedTask ? 'To-Do' : selectedTask.status === 'archived' ? 'archived tasks' : 'board'
        }
        canCreate={canCreate}
        canEdit={canEditTask}
        canDelete={canDeleteTask}
      />
    );
  }

  const stats = {
    new: tasksByStatus.new.length,
    in_progress: tasksByStatus.in_progress.length,
    completed: tasksByStatus.completed.length,
  };
  const waiting = WAITING_STATUSES.flatMap((status) => tasksByStatus[status]).sort((a, b) =>
    (a.follow_up_date || '9999').localeCompare(b.follow_up_date || '9999'),
  );
  const due = waiting.filter((task) => task.follow_up_date && task.follow_up_date <= today);
  const visibleWaiting =
    statusFilter === 'all' || statusFilter === 'open'
      ? waiting
      : statusFilter === 'follow_up'
        ? due
        : waiting.filter((task) => task.status === statusFilter);
  const openCount = stats.new + stats.in_progress + waiting.length;
  const toggleStatus = (next: TaskStatusFilter) => {
    setStatusFilter(statusFilter === next ? 'all' : next);
    if (tab !== 'board') setTab('board');
  };
  const filtersActive = statusFilter !== 'all' || scope !== 'all' || filters.search.trim() !== '';
  const boardCount = tasks.length - archivedTasks.length;
  const clearFilters = () => {
    setFilters({ ...filters, search: '' });
    // Clear both URL filters in a single navigation, preserving the active module.
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        params.delete('status');
        params.delete('scope');
        return params;
      },
      { replace: true },
    );
  };

  return (
    <DsPage>
      <PageHeader
        title="To-Do"
        description={
          tab === 'skills'
            ? 'Skills library and operating manual'
            : tab === 'renewals'
              ? 'Policies coming up to their anniversary, each made into a task.'
              : 'Track progress, manage workloads and collaborate with your team.'
        }
        actions={
          tab !== 'skills' &&
          tab !== 'renewals' && (
            <>
              {selfId && <TaskAlerts tasks={tasks} selfId={selfId} onOpen={handleViewTask} />}
              {canCreate && (
                <DsButton variant="primary" onClick={handleCreateTask}>
                  <Plus aria-hidden="true" />
                  New task
                </DsButton>
              )}
            </>
          )
        }
      />

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as (typeof TASK_TABS)[number])}
        className="gap-5"
      >
        <NavTabsList aria-label="To-Do views">
          <NavTabsTrigger value="board" count={error || isLoading ? undefined : boardCount}>
            Board
          </NavTabsTrigger>
          <NavTabsTrigger value="skills">Skills</NavTabsTrigger>
          {canScanRenewals && <NavTabsTrigger value="renewals">Renewals</NavTabsTrigger>}
          <NavTabsTrigger
            value="archived"
            count={error || isLoading ? undefined : archivedTasks.length}
          >
            Archived
          </NavTabsTrigger>
        </NavTabsList>

        {tab === 'skills' ? (
          <TabsContent value="skills" className="mt-0 min-w-0">
            <SkillsLibrary />
          </TabsContent>
        ) : tab === 'renewals' ? (
          <TabsContent value="renewals" className="mt-0 min-w-0">
            <RenewalAlertScanner />
          </TabsContent>
        ) : isLoading ? (
          <TaskBoardBodySkeleton />
        ) : error ? (
          <ErrorState
            title="Unable to load tasks"
            description="Something went wrong while loading tasks. Nothing you entered was lost."
            onRetry={() => void refetch()}
            details={(error as Error).message || undefined}
          />
        ) : (
          <>
            <TabsContent value="archived" className="mt-0">
              <ArchivedTasksView
                tasks={archivedTasks}
                onViewTask={handleViewTask}
                canEdit={canEditTask}
                canDelete={canDeleteTask}
              />
            </TabsContent>

            <TabsContent value="board" className="mt-0 space-y-5">
              {directory.isLoading ? (
                <span role="status" className="ds-meta">
                  Loading staff
                </span>
              ) : directory.error ? (
                <div role="alert" className="ds-toolbar">
                  Staff directory unavailable
                  <DsButton size="sm" onClick={() => void directory.refetch()}>
                    Retry
                  </DsButton>
                </div>
              ) : (
                <TaskViews owners={owners} scope={scope} onChange={setScope} />
              )}
              <div role="group" aria-label="Filter tasks by status" className="ds-stats">
                <FilterStatCard
                  label="Open"
                  value={openCount}
                  meta={`${waiting.length} waiting or in review`}
                  active={statusFilter === 'open'}
                  onClick={() => toggleStatus('open')}
                />
                <FilterStatCard
                  label="To do"
                  value={stats.new}
                  meta="Needs attention"
                  tone={stats.new > 0 ? 'attention' : 'default'}
                  active={statusFilter === 'new'}
                  onClick={() => toggleStatus('new')}
                />
                <FilterStatCard
                  label="In progress"
                  value={stats.in_progress}
                  meta="Currently active"
                  active={statusFilter === 'in_progress'}
                  onClick={() => toggleStatus('in_progress')}
                />
                <FilterStatCard
                  label="Completed"
                  value={stats.completed}
                  meta="Finished tasks"
                  active={statusFilter === 'completed'}
                  onClick={() => toggleStatus('completed')}
                />
              </div>

              <div className="ds-toolbar">
                <input
                  type="search"
                  aria-label="Search tasks"
                  placeholder="Search title, description or tags…"
                  value={filters.search}
                  onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                  className="ds-input sm:min-w-[320px]"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <FilterChip<TaskStatusFilter>
                    label="Status"
                    value={statusFilter}
                    allValue="all"
                    onChange={setStatusFilter}
                    options={[
                      { value: 'open', label: 'Open', count: openCount },
                      ...BOARD_STATES.map((value) => ({
                        value,
                        label: STATUS_DISPLAY_LABELS[value],
                        count: tasksByStatus[value].length,
                      })),
                      { value: 'follow_up', label: 'Follow-ups due', count: due.length },
                    ]}
                  />
                  <button
                    type="button"
                    className={statusFilter === 'follow_up' ? 'ds-chip on' : 'ds-chip'}
                    aria-pressed={statusFilter === 'follow_up'}
                    onClick={() => toggleStatus('follow_up')}
                  >
                    Follow-ups due ({due.length})
                  </button>
                  {filtersActive && <ClearFiltersButton onClick={clearFilters} />}
                </div>
              </div>

              {visibleWaiting.length > 0 && (
                <WaitingTasks
                  tasks={visibleWaiting}
                  today={today}
                  owners={owners}
                  onOpen={handleViewTask}
                />
              )}

              {filtersActive &&
                !visibleWaiting.length &&
                visibleColumns.every((status) => (tasksByStatus[status] ?? []).length === 0) && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-nw-line bg-white px-4 py-3 text-sm text-nw-text-2"
                  >
                    <span className="flex-1">No tasks match your filters.</span>
                    <ClearFiltersButton onClick={clearFilters} />
                  </div>
                )}

              {visibleColumns.length > 0 && (
                <DragDropContext
                  onDragEnd={(result) => {
                    if (canEditTask) void handleDragEnd(result);
                  }}
                >
                  <div
                    className="ds-board"
                    style={
                      visibleColumns.length !== 3
                        ? {
                            gridTemplateColumns: `repeat(${visibleColumns.length}, minmax(0, 1fr))`,
                          }
                        : undefined
                    }
                  >
                    {visibleColumns.map((status) => (
                      <TaskColumn
                        key={status}
                        status={status}
                        tasks={tasksByStatus[status]}
                        owners={owners}
                        canCreate={canCreate}
                        canDrag={canEditTask && canReorder}
                        onEditTask={handleEditTask}
                        onStart={(task) => {
                          if (!canEditTask) return;
                          start.begin(task);
                          handleViewTask(task);
                        }}
                        onViewTask={handleViewTask}
                        canEdit={canEditTask}
                        canDelete={canDeleteTask}
                      />
                    ))}
                  </div>
                </DragDropContext>
              )}
            </TabsContent>
          </>
        )}
      </Tabs>
    </DsPage>
  );
}
