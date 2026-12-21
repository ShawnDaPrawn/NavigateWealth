/**
 * Task Management Module - Task Column Component
 * Navigate Wealth Admin Dashboard
 *
 * One of the board's three columns: To do, Review or Completed.
 * Includes droppable area for drag-and-drop functionality
 *
 * @module tasks/components/TaskColumn
 */

import { Droppable } from '@hello-pangea/dnd';
import type { Task } from '../types';
import type { ClientOption } from '../taskClientApi';
import { COLUMN_LABELS, type BoardColumn } from '../taskReview';
import { TaskCard } from './TaskCard';

// ============================================================================
// TYPES
// ============================================================================

interface TaskColumnProps {
  column: BoardColumn;
  tasks: Task[];
  /** The signed-in person, for "Waiting for you". */
  selfId?: string;
  owners: ReadonlyMap<string, { name: string }>;
  /** Linked clients by task id, for staff with Client Management access. */
  clients?: ReadonlyMap<string, ClientOption>;
  canCreate: boolean;
  canDrag: boolean;
  onEditTask: (task: Task) => void;
  onViewTask: (task: Task) => void;
  /** Whether current user can edit tasks */
  canEdit?: boolean;
  onStart: (task: Task) => void;
  onSendForReview: (task: Task) => void;
  /** Whether current user can delete tasks */
  canDelete?: boolean;
}

// ============================================================================
// COMPONENT
// ============================================================================

/**
 * Task column component
 * Displays tasks in a droppable Kanban column
 */
export function TaskColumn({
  column,
  tasks,
  selfId,
  owners,
  clients,
  canCreate,
  canDrag,
  onEditTask,
  onViewTask,
  onStart,
  onSendForReview,
  canEdit,
  canDelete,
}: TaskColumnProps) {
  return (
    <div className="ds-col">
      <div className="ds-col-h">
        <span>{COLUMN_LABELS[column]}</span>
        <span className="ds-count">{tasks.length}</span>
      </div>

      <Droppable droppableId={column}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={`flex min-h-[80px] flex-col gap-2 rounded-lg ${
              snapshot.isDraggingOver ? 'bg-nw-violet-50' : ''
            }`}
          >
            {tasks.length === 0 ? (
              <p className="ds-meta px-1 py-6 text-center">{EMPTY[column]}</p>
            ) : (
              tasks.map((task, index) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  ownerName={task.assignee_id ? owners.get(task.assignee_id)?.name : undefined}
                  owners={owners}
                  selfId={selfId}
                  client={clients?.get(task.id)}
                  canCreate={canCreate}
                  canDrag={canDrag}
                  index={index}
                  onEdit={onEditTask}
                  onStart={onStart}
                  onSendForReview={onSendForReview}
                  onViewDetails={onViewTask}
                  canEdit={canEdit}
                  canDelete={canDelete}
                />
              ))
            )}
            {provided.placeholder}
          </div>
        )}
      </Droppable>
    </div>
  );
}

const EMPTY: Record<BoardColumn, string> = {
  todo: 'Nothing to do.',
  review: 'Nothing waiting for review.',
  completed: 'Nothing completed yet.',
};
