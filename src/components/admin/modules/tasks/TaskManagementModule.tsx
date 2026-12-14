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
import { TaskColumn } from './components/TaskColumn';
import { TaskPage } from './components/TaskPage';
import { ArchivedTasksView } from './components/ArchivedTasksView';
import { TaskBoardBodySkeleton } from './components/TasksSkeleton';
import { STATUS_DISPLAY_LABELS } from './constants';
import type { TaskStatus } from './types';
import { useCurrentUserPermissions } from '../personnel';

const TASK_TABS = ['board', 'skills', 'archived'] as const;
/** The board's status filter: a stat card or the Status chip sets it. */
const TASK_STATUS_FILTERS = ['all', 'open', 'new', 'in_progress', 'completed'] as const;
type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number];

const COLUMNS_FOR_FILTER: Record<TaskStatusFilter, TaskStatus[]> = {
  all: ['new', 'in_progress', 'completed'],
  open: ['new', 'in_progress'],
  new: ['new'],
  in_progress: ['in_progress'],
  completed: ['completed'],
};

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
  const [tab, setTab] = useUrlState('tab', 'board', TASK_TABS, { clears: ['skill'] });
  const [statusFilter, setStatusFilter] = useUrlState<TaskStatusFilter>(
    'status',
    'all',
    TASK_STATUS_FILTERS,
  );
  const visibleColumns = COLUMNS_FOR_FILTER[statusFilter];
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
  const tabLabel = { archived: 'Archived', board: 'Board', skills: 'Skills' }[tab];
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
  const openCount = stats.new + stats.in_progress;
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
            : 'Track progress, manage workloads and collaborate with your team.'
        }
        actions={
          tab !== 'skills' && (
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
                  meta="To do + in progress"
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
                  <FilterChip
                    label="Status"
                    value={statusFilter}
                    allValue="all"
                    onChange={setStatusFilter}
                    options={[
                      { value: 'open', label: 'Open', count: openCount },
                      {
                        value: 'new',
                        label: STATUS_DISPLAY_LABELS.new,
                        count: stats.new,
                      },
                      {
                        value: 'in_progress',
                        label: STATUS_DISPLAY_LABELS.in_progress,
                        count: stats.in_progress,
                      },
                      {
                        value: 'completed',
                        label: STATUS_DISPLAY_LABELS.completed,
                        count: stats.completed,
                      },
                    ]}
                  />
                  {filtersActive && <ClearFiltersButton onClick={clearFilters} />}
                </div>
              </div>

              {filtersActive &&
                visibleColumns.every((status) => (tasksByStatus[status] ?? []).length === 0) && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-nw-line bg-white px-4 py-3 text-sm text-nw-text-2"
                  >
                    <span className="flex-1">No tasks match your filters.</span>
                    <ClearFiltersButton onClick={clearFilters} />
                  </div>
                )}

              <div>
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
              </div>
            </TabsContent>
          </>
        )}
      </Tabs>
    </DsPage>
  );
}
