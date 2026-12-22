import React from 'react';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { Checkbox } from '../../../../ui/checkbox';
import { Skeleton } from '../../../../ui/skeleton';
import { format, isValid, parseISO } from 'date-fns';
import { CheckSquare, GripVertical, X } from 'lucide-react';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import type { TaskChecklistItem } from '../types';

/** "Claude (agent) · 22 Dec, 11:05": who ticked the step and when. */
function tickedBy({ done_by, done_at }: TaskChecklistItem) {
  const at = parseISO(done_at ?? '');
  return isValid(at) ? `${done_by} · ${format(at, 'd MMM, HH:mm')}` : done_by;
}

interface TaskChecklistSectionProps {
  checklistItems: TaskChecklistItem[];
  disabled: boolean;
  working?: boolean;
  retry?: () => void;
  newChecklistItem: string;
  setNewChecklistItem: React.Dispatch<React.SetStateAction<string>>;
  handleAddChecklistItem: () => void;
  handleToggleChecklistItem: (itemId: string) => void;
  handleDeleteChecklistItem: (itemId: string) => void;
  handleDragEnd: (result: DropResult) => void;
  /** Items still loading: rows shaped like the list. */
  isLoading?: boolean;
}

export function TaskChecklistSection({
  checklistItems,
  disabled,
  working,
  retry,
  newChecklistItem,
  setNewChecklistItem,
  handleAddChecklistItem,
  handleToggleChecklistItem,
  handleDeleteChecklistItem,
  handleDragEnd,
  isLoading = false,
}: TaskChecklistSectionProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="text-gray-500">
            <CheckSquare className="w-5 h-5" />
          </div>
          <h3 className="font-medium text-gray-900">
            {working && !disabled && !checklistItems.length ? 'Add your first step' : 'Checklist'}
          </h3>
        </div>
      </div>

      <div className="sm:pl-9 space-y-4">
        {/* Progress Bar */}
        {checklistItems.length > 0 && (
          <div className="flex items-center gap-3 text-sm text-gray-600 mb-2">
            <span className="text-xs font-medium w-8 text-right">
              {Math.round(
                (checklistItems.filter((i) => i.completed).length / checklistItems.length) * 100,
              )}
              %
            </span>
            <div className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-green-500 transition-all duration-300"
                style={{
                  width: `${Math.round((checklistItems.filter((i) => i.completed).length / checklistItems.length) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {isLoading && (
          <div role="status" aria-label="Loading checklist" className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-8 w-full rounded-md" />
            ))}
          </div>
        )}

        {/* Checklist Items */}
        {retry && (
          <Button type="button" variant="outline" onClick={retry}>
            Retry checklist
          </Button>
        )}
        <DragDropContext onDragEnd={handleDragEnd}>
          <Droppable droppableId="checklist">
            {(provided) => (
              <div {...provided.droppableProps} ref={provided.innerRef} className="space-y-2">
                {checklistItems.map((item, index) => (
                  <Draggable
                    key={item.id}
                    isDragDisabled={disabled}
                    draggableId={item.id}
                    index={index}
                  >
                    {(provided, snapshot) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.draggableProps}
                        className={`flex items-center gap-3 group p-2 hover:bg-gray-50 rounded-md transition-colors ${snapshot.isDragging ? 'bg-white shadow-lg z-50 ring-1 ring-gray-200' : ''}`}
                      >
                        <div
                          {...provided.dragHandleProps}
                          className="text-gray-400 cursor-grab active:cursor-grabbing hover:text-gray-600"
                        >
                          <GripVertical className="h-4 w-4" />
                        </div>
                        <Checkbox
                          id={`checklist-${item.id}`}
                          disabled={disabled}
                          checked={item.completed}
                          onCheckedChange={() => handleToggleChecklistItem(item.id)}
                        />
                        <div className="grid min-w-0 flex-1 gap-0.5 [overflow-wrap:anywhere]">
                          <Label
                            htmlFor={`checklist-${item.id}`}
                            className={`text-sm cursor-pointer ${item.completed ? 'line-through text-gray-500' : 'text-gray-900'}`}
                          >
                            {item.text}
                          </Label>
                          {item.completed && item.done_by && (
                            <span className="ds-meta">{tickedBy(item)}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label="Remove checklist item"
                          onClick={() => handleDeleteChecklistItem(item.id)}
                          className="text-gray-400 hover:text-red-500 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </Draggable>
                ))}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>

        {/* Add Item Input */}
        <div className="sm:pl-8">
          <div className="flex gap-2">
            <Input
              disabled={disabled}
              maxLength={500}
              value={newChecklistItem}
              onChange={(e) => setNewChecklistItem(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddChecklistItem())}
              placeholder="Add an item..."
              aria-label="Add a checklist step"
              className="min-w-0 flex-1 h-9 text-sm"
            />
            <Button
              type="button"
              onClick={handleAddChecklistItem}
              disabled={disabled || !newChecklistItem.trim()}
              variant="secondary"
              className="shrink-0 h-9"
            >
              Add
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
