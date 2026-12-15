/**
 * Task Management Module - Task Column Component
 * Navigate Wealth Admin Dashboard
 *
 * Kanban column for displaying tasks of a specific status
 * Includes droppable area for drag-and-drop functionality
 *
 * @module tasks/components/TaskColumn
 */

import { Droppable } from '@hello-pangea/dnd';
import type { Task, TaskStatus } from '../types';
import { STATUS_DISPLAY_LABELS } from '../constants';
import { TaskCard } from './TaskCard';

// ============================================================================
// TYPES
// ============================================================================

interface TaskColumnProps {
  status: TaskStatus;
  tasks: Task[];
  owners: ReadonlyMap<string, { name: string }>;
  canCreate: boolean;
  canDrag: boolean;
  onEditTask: (task: Task) => void;
  onViewTask: (task: Task) => void;
  /** Whether current user can edit tasks */
  canEdit?: boolean;
  onStart: (task: Task) => void;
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
  status,
  tasks,
  owners,
  canCreate,
  canDrag,
  onEditTask,
  onViewTask,
  onStart,
  canEdit,
  canDelete,
}: TaskColumnProps) {
  return (
    <div className="ds-col">
      <div className="ds-col-h">
        <span>{STATUS_DISPLAY_LABELS[status]}</span>
        <span className="ds-count">{tasks.length}</span>
      </div>

      <Droppable droppableId={status}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={`flex min-h-[80px] flex-col gap-2 rounded-lg ${
              snapshot.isDraggingOver ? 'bg-nw-violet-50' : ''
            }`}
          >
            {tasks.length === 0 ? (
              <p className="ds-meta px-1 py-6 text-center">
                No tasks here.{canDrag && ' Drag one in.'}
              </p>
            ) : (
              tasks.map((task, index) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  ownerName={task.assignee_id ? owners.get(task.assignee_id)?.name : undefined}
                  canCreate={canCreate}
                  canDrag={canDrag}
                  index={index}
                  onEdit={onEditTask}
                  onStart={onStart}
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
