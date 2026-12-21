/**
 * To-Do (Task Management) Module
 * Kanban board with Supabase backend. A task opens as a page of its own,
 * kept in the address (?task=<id>, or ?task=new for a new task).
 * Navigate Wealth Admin Dashboard
 */

import { useEffect, useMemo } from 'react';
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
import { moduleSearchParams } from '../../layout/moduleSearchParams';
import { useBoardClients, useTasks, useTaskBoard, useTaskPeople } from './hooks';
import { getOwnerWorkload, TASK_VIEWS } from './taskOwnership';
import { TaskViews } from './components/TaskViews';
import { TaskAlerts } from './components/TaskAlerts';
import { useStartTask } from './hooks/useStartTask';
import { TaskColumn } from './components/TaskColumn';
import { TaskPage } from './components/TaskPage';
import { ArchivedTasksView } from './components/ArchivedTasksView';
import { TaskBoardBodySkeleton } from './components/TasksSkeleton';
import { STATUS_DISPLAY_LABELS } from './constants';
import { useTaskToday } from './hooks/useTaskToday';
import { SendForReview } from './components/SendForReview';
import { BOARD_COLUMNS, COLUMN_LABELS, type BoardColumn } from './taskReview';
import { getOverdueDays } from './utils';
import type { Task } from './types';
import { useCurrentUserPermissions } from '../personnel';

const TASK_TABS = ['board', 'archived'] as const;
/** The states a task in To do can be in. */
const TO_DO_STATES = [
  'new',
  'in_progress',
  'waiting_client',
  'waiting_provider',
  'blocked',
] as const;
/**
 * The board's filter: a stat card or the Status chip sets it. A column filter
 * shows whole columns; any other filter picks cards, and the cards then stay
 * where they are (dragging would reorder a partial column).
 */
const COLUMN_FILTERS = ['all', 'open', ...BOARD_COLUMNS] as const;
const TASK_STATUS_FILTERS = [...COLUMN_FILTERS, ...TO_DO_STATES, 'overdue', 'follow_up'] as const;
type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number];
const isColumnFilter = (value: TaskStatusFilter) =>
  (COLUMN_FILTERS as readonly string[]).includes(value);

/** The address names a new task with this id. */
const NEW_TASK = 'new';

export function TaskManagementModule() {
  const { data: tasks = [], isLoading, error, refetch } = useTasks();
  const directory = useTaskPeople();
  const selfId = directory.data?.selfId;
  const clients = useBoardClients(tasks);
  const owners = useMemo(
    () => getOwnerWorkload(tasks, directory.data?.people),
    [tasks, directory.data],
  );
  const [scope, setScope] = useUrlState('scope', 'all', [
    ...TASK_VIEWS.map((view) => view.value),
    ...Array.from(owners.keys(), (id) => 'owner-' + id),
  ]);
  const [searchParams, setSearchParams] = useSearchParams();
  const { canDo, isSuperAdmin, permissions } = useCurrentUserPermissions();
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
    tasksByColumn,
    sending,
    setSending,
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
  const [tab, setTab] = useUrlState('tab', 'board', TASK_TABS);

  // To-Do → Skills moved to Agent Hub → Skills. An old address takes a super
  // admin there; anyone else lands on the board and reads a procedure from a
  // task ("Choose skill" previews every published one).
  // Only while the address is still To-Do's: Agent Hub uses `tab=skills` too.
  const oldSkills =
    searchParams.get('module') === 'tasks' && searchParams.get('tab') === 'skills'
      ? (searchParams.get('skill') ?? '')
      : null;
  useEffect(() => {
    if (oldSkills === null || !permissions) return;
    const next = moduleSearchParams(isSuperAdmin ? 'password-manager' : 'tasks');
    if (isSuperAdmin) {
      next.set('tab', 'skills');
      if (oldSkills) next.set('procedure', oldSkills);
    }
    setSearchParams(next, { replace: true });
  }, [oldSkills, permissions, isSuperAdmin, setSearchParams]);
  const [statusFilter, setStatusFilter] = useUrlState<TaskStatusFilter>(
    'status',
    'all',
    TASK_STATUS_FILTERS,
  );
  const today = useTaskToday();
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
  const tabLabel = { archived: 'Archived', board: 'Board' }[tab];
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

  const { todo, review, completed } = tasksByColumn;
  const open = [...todo, ...review];
  const started = todo.filter((task) => task.status !== 'new').length;
  const waitingForMe = review.filter((task) => selfId && task.reviewer_id === selfId).length;
  const late = open.map(getOverdueDays).filter((days) => days > 0);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const completedThisWeek = completed.filter((task) => (task.completed_at ?? '') >= weekAgo).length;
  const followUpDue = (task: Task) => !!task.follow_up_date && task.follow_up_date <= today;
  const due = open.filter(followUpDue);
  const columnFilter = isColumnFilter(statusFilter);
  const visibleColumns = BOARD_COLUMNS.filter((column) =>
    statusFilter === 'all'
      ? true
      : statusFilter === 'open' || statusFilter === 'overdue' || statusFilter === 'follow_up'
        ? column !== 'completed'
        : columnFilter
          ? column === statusFilter
          : column === 'todo',
  );
  const picked = (task: Task) =>
    columnFilter ||
    (statusFilter === 'overdue'
      ? getOverdueDays(task) > 0
      : statusFilter === 'follow_up'
        ? followUpDue(task)
        : task.status === statusFilter);
  const shown = Object.fromEntries(
    BOARD_COLUMNS.map((column) => [column, tasksByColumn[column].filter(picked)]),
  ) as Record<BoardColumn, Task[]>;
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
        description="Track progress, manage workloads and collaborate with your team."
        actions={
          <>
            {selfId && <TaskAlerts tasks={tasks} selfId={selfId} onOpen={handleViewTask} />}
            {canCreate && (
              <DsButton variant="primary" onClick={handleCreateTask}>
                <Plus aria-hidden="true" />
                New task
              </DsButton>
            )}
          </>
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
          <NavTabsTrigger
            value="archived"
            count={error || isLoading ? undefined : archivedTasks.length}
          >
            Archived
          </NavTabsTrigger>
        </NavTabsList>

        {isLoading ? (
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
                  label={COLUMN_LABELS.todo}
                  value={todo.length}
                  meta={`${started} started`}
                  active={statusFilter === 'todo'}
                  onClick={() => toggleStatus('todo')}
                />
                <FilterStatCard
                  label="In review"
                  value={review.length}
                  meta={`${waitingForMe} waiting for you`}
                  tone={waitingForMe > 0 ? 'attention' : 'default'}
                  active={statusFilter === 'review'}
                  onClick={() => toggleStatus('review')}
                />
                <FilterStatCard
                  label="Overdue"
                  value={late.length}
                  meta={
                    late.length
                      ? `Oldest is ${Math.max(...late)} ${Math.max(...late) === 1 ? 'day' : 'days'} late`
                      : 'Nothing late'
                  }
                  tone={late.length > 0 ? 'attention' : 'default'}
                  active={statusFilter === 'overdue'}
                  onClick={() => toggleStatus('overdue')}
                />
                <FilterStatCard
                  label={COLUMN_LABELS.completed}
                  value={completed.length}
                  meta={`${completedThisWeek} this week`}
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
                      { value: 'open', label: 'Open', count: open.length },
                      { value: 'todo', label: COLUMN_LABELS.todo, count: todo.length },
                      ...TO_DO_STATES.map((value) => ({
                        value,
                        label: STATUS_DISPLAY_LABELS[value],
                        count: tasksByStatus[value].length,
                      })),
                      { value: 'review', label: 'In review', count: review.length },
                      {
                        value: 'completed',
                        label: COLUMN_LABELS.completed,
                        count: completed.length,
                      },
                      { value: 'overdue', label: 'Overdue', count: late.length },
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

              {filtersActive && visibleColumns.every((column) => shown[column].length === 0) && (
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
                    if (canEditTask && columnFilter) void handleDragEnd(result);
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
                    {visibleColumns.map((column) => (
                      <TaskColumn
                        key={column}
                        column={column}
                        tasks={shown[column]}
                        selfId={selfId}
                        owners={owners}
                        clients={clients}
                        canCreate={canCreate}
                        canDrag={canEditTask && canReorder && columnFilter}
                        onEditTask={handleEditTask}
                        onStart={(task) => {
                          if (!canEditTask) return;
                          start.begin(task);
                          handleViewTask(task);
                        }}
                        onSendForReview={(task) => {
                          if (canEditTask) setSending(task);
                        }}
                        onViewTask={handleViewTask}
                        canEdit={canEditTask}
                        canDelete={canDeleteTask}
                      />
                    ))}
                  </div>
                </DragDropContext>
              )}
              <SendForReview task={sending} onClose={() => setSending(null)} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </DsPage>
  );
}
