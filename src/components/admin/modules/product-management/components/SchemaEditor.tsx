import { useState } from 'react';
import { MoreHorizontal, GripVertical } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';

import { Input } from '../../../../ui/input';
import { Checkbox } from '../../../../ui/checkbox';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { DsButton } from '../../../layout/page';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import type { DropResult } from '@hello-pangea/dnd';
import { ProductField, FIELD_TYPES, ProductCategoryId } from '../types';
import { OptionsManager } from './OptionsManager';
import { FieldDetails } from './FieldDetails';
import { hasFieldDetails, plainKeyName } from '../structureFields';
import { getAvailableKeysForCategory } from '../keyMappingHelpers';

interface SchemaEditorProps {
  currentFields: ProductField[];
  updateFields: (fields: ProductField[]) => void;
  selectedCategoryId: ProductCategoryId;
}

/**
 * The fields of one product structure (design PM-Structure). Adding and
 * saving sit in the page header; Funds and Beneficiaries fields say what they
 * capture in a panel under their row.
 */
export function SchemaEditor({
  currentFields,
  updateFields,
  selectedCategoryId,
}: SchemaEditorProps) {
  // Only assignable (not calculated) client keys can be filled by a field.
  const availableKeys = getAvailableKeysForCategory(selectedCategoryId);

  const handleRemoveField = (id: string) => {
    updateFields(currentFields.filter((f) => f.id !== id));
  };

  const handleUpdateField = (
    id: string,
    key: keyof ProductField,
    value: ProductField[keyof ProductField],
  ) => {
    // A field's settings belong to its type, so a new type starts without them.
    const reset = key === 'type' ? { settings: undefined } : {};
    updateFields(currentFields.map((f) => (f.id === id ? { ...f, ...reset, [key]: value } : f)));
  };

  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return;
    const items = Array.from(currentFields);
    const [reorderedItem] = items.splice(result.source.index, 1);
    items.splice(result.destination.index, 0, reorderedItem);
    updateFields(items);
  };

  const [fieldToDelete, setFieldToDelete] = useState<ProductField | null>(null);

  // PM-Structure column order: Field · Type · Fills the client's · Options · Required · actions
  const gridTemplateColumns =
    '20px minmax(150px,1.5fr) minmax(130px,1fr) minmax(150px,1.3fr) minmax(104px,0.8fr) 64px 32px';

  return (
    <section className="ds-card flex min-w-0 flex-col overflow-hidden">
      <div className="relative overflow-x-auto">
        <div className="min-w-[720px]">
          <div
            className="grid items-center gap-2.5 border-b border-nw-line bg-nw-paper px-3.5 py-2.5 text-[12px] font-medium text-nw-text-3"
            style={{ gridTemplateColumns }}
          >
            <div>
              <span className="sr-only">Reorder</span>
            </div>
            <div>Field</div>
            <div>Type</div>
            <div>Fills the client’s</div>
            <div>Options</div>
            <div>Required</div>
            <div>
              <span className="sr-only">Actions</span>
            </div>
          </div>

          <DragDropContext onDragEnd={handleDragEnd}>
            <Droppable droppableId="fields">
              {(provided) => (
                <div
                  {...provided.droppableProps}
                  ref={provided.innerRef}
                  className="divide-y divide-nw-line"
                >
                  {currentFields.length === 0 ? (
                    <p className="ds-meta py-10 text-center">
                      No fields yet. Add the first one from the top of the page.
                    </p>
                  ) : (
                    currentFields.map((field, index) => (
                      <Draggable key={field.id} draggableId={field.id} index={index}>
                        {(provided, snapshot) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.draggableProps}
                            className={
                              snapshot.isDragging
                                ? 'z-50 bg-nw-violet-50 shadow-lg'
                                : hasFieldDetails(field.type)
                                  ? 'bg-nw-paper'
                                  : 'bg-white'
                            }
                          >
                            <div
                              className="grid items-center gap-2.5 px-3.5 py-2"
                              style={{ gridTemplateColumns }}
                            >
                              <div
                                {...provided.dragHandleProps}
                                className="group flex cursor-grab justify-center active:cursor-grabbing"
                                aria-label={`Reorder ${field.name || 'field'}`}
                              >
                                <GripVertical className="h-4 w-4 text-nw-text-3 group-hover:text-nw-ink" />
                              </div>

                              <Input
                                value={field.name}
                                onChange={(e) =>
                                  handleUpdateField(field.id, 'name', e.target.value)
                                }
                                aria-label="Field name"
                                className="h-8 text-[13px]"
                              />

                              <Select
                                value={field.type}
                                onValueChange={(val) => handleUpdateField(field.id, 'type', val)}
                              >
                                <SelectTrigger
                                  className="h-8 text-[13px]"
                                  aria-label={`Type of ${field.name || 'field'}`}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {FIELD_TYPES.map((type) => (
                                    <SelectItem key={type.value} value={type.value}>
                                      {type.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>

                              {availableKeys.length > 0 ? (
                                <Select
                                  value={field.keyId || '__none__'}
                                  onValueChange={(val) =>
                                    handleUpdateField(
                                      field.id,
                                      'keyId',
                                      val === '__none__' ? undefined : val,
                                    )
                                  }
                                >
                                  <SelectTrigger
                                    className={`h-8 border-transparent bg-transparent px-2 text-[13px] shadow-none hover:border-nw-line ${
                                      field.keyId ? 'text-nw-ink' : 'text-nw-text-3'
                                    }`}
                                    aria-label={`What ${field.name || 'this field'} fills in the client’s record`}
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="__none__">None</SelectItem>
                                    {availableKeys.map((key) => {
                                      const taken = currentFields.some(
                                        (f) => f.keyId === key.id && f.id !== field.id,
                                      );
                                      return (
                                        <SelectItem key={key.id} value={key.id} disabled={taken}>
                                          {plainKeyName(key.name)}
                                          {taken ? ' (filled by another field)' : ''}
                                        </SelectItem>
                                      );
                                    })}
                                  </SelectContent>
                                </Select>
                              ) : (
                                <span className="px-2 text-[13px] text-nw-text-3">None</span>
                              )}

                              <div>
                                {field.type === 'dropdown' && (
                                  <OptionsManager
                                    options={field.options || []}
                                    fieldName={field.name}
                                    onChange={(newOptions) =>
                                      handleUpdateField(field.id, 'options', newOptions)
                                    }
                                  />
                                )}
                              </div>

                              <div className="flex">
                                <Checkbox
                                  checked={!!field.required}
                                  onCheckedChange={(checked) =>
                                    handleUpdateField(field.id, 'required', checked === true)
                                  }
                                  aria-label={`${field.name || 'Field'} is required`}
                                />
                              </div>

                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <DsButton
                                    size="sm"
                                    variant="ghost"
                                    aria-label={`Field actions for ${field.name || 'Untitled'}`}
                                  >
                                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                                  </DsButton>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    className="text-red-700 focus:text-red-700"
                                    onSelect={() => setFieldToDelete(field)}
                                  >
                                    Delete field
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                            {hasFieldDetails(field.type) && (
                              // On a phone the table scrolls sideways; the panel stays in view at the screen's width.
                              <div className="sticky left-0 max-w-[calc(100vw-4rem)] px-3.5 pb-3.5 sm:max-w-none sm:pl-[46px]">
                                <FieldDetails
                                  field={field}
                                  categoryId={selectedCategoryId}
                                  onSettings={(settings) =>
                                    handleUpdateField(field.id, 'settings', settings)
                                  }
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </Draggable>
                    ))
                  )}
                  {provided.placeholder}
                </div>
              )}
            </Droppable>
          </DragDropContext>
        </div>
      </div>

      <AlertDialog open={!!fieldToDelete} onOpenChange={(open) => !open && setFieldToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete field?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete the field{' '}
              <span className="font-medium text-nw-ink">“{fieldToDelete?.name || 'Untitled'}”</span>
              ? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (fieldToDelete) handleRemoveField(fieldToDelete.id);
                setFieldToDelete(null);
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete field
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
