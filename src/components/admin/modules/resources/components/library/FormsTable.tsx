/**
 * The practice's forms as a table: tick one or more to work with them
 * together, open one by its name, or edit it in the builder. On a phone the
 * kind and date sit under the name, and Edit moves into the row's menu.
 *
 * An uploaded PDF is not built here, so it has no Edit or Duplicate, and it
 * opens on its own page: it is not ticked with the built forms (yet).
 */
import { MoreHorizontal } from 'lucide-react';
import { Checkbox } from '../../../../../ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../../ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../../ui/table';
import { DsButton, DsPill } from '../../../../layout/page';
import type { FormDefinition } from '../../types';
import { formatDay, isArchived, isUploaded, kindOf } from './formLibrary';

export interface FormRowActions {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onOpen: (form: FormDefinition) => void;
  onEdit: (form: FormDefinition) => void;
  onDuplicate: (form: FormDefinition) => void;
  onSetArchived: (form: FormDefinition, archived: boolean) => void;
  onDelete: (form: FormDefinition) => void;
}

interface FormsTableProps extends FormRowActions {
  forms: FormDefinition[];
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
}

function RowMenu({ form, ...actions }: FormRowActions & { form: FormDefinition }) {
  const archived = isArchived(form);
  const uploaded = isUploaded(form);
  const { canEdit, canDelete } = actions;
  const canCreate = actions.canCreate && !uploaded;
  if (!canCreate && !canEdit && !canDelete) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <DsButton variant="ghost" size="sm" aria-label={`More actions for ${form.name}`}>
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </DsButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {canEdit && !uploaded && (
          <DropdownMenuItem className="sm:hidden" onClick={() => actions.onEdit(form)}>
            Edit
          </DropdownMenuItem>
        )}
        {canCreate && (
          <DropdownMenuItem onClick={() => actions.onDuplicate(form)}>Duplicate</DropdownMenuItem>
        )}
        {canEdit && (
          <DropdownMenuItem onClick={() => actions.onSetArchived(form, !archived)}>
            {archived ? 'Restore' : 'Archive'}
          </DropdownMenuItem>
        )}
        {canDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => actions.onDelete(form)}>
              Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FormsTable({
  forms,
  selected,
  onToggle,
  onToggleAll,
  ...actions
}: FormsTableProps) {
  const tickable = forms.filter((form) => !isUploaded(form));
  const picked = tickable.filter((form) => selected.has(form.id)).length;
  const all = picked > 0 && picked === tickable.length;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            {tickable.length > 0 && (
              <Checkbox
                aria-label={all ? 'Clear the selection' : 'Select every form'}
                checked={all ? true : picked > 0 ? 'indeterminate' : false}
                onCheckedChange={onToggleAll}
              />
            )}
          </TableHead>
          <TableHead>Form</TableHead>
          <TableHead className="hidden sm:table-cell">Kind</TableHead>
          <TableHead className="hidden sm:table-cell">Updated</TableHead>
          <TableHead className="text-right">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {forms.map((form) => {
          const uploaded = isUploaded(form);
          const on = !uploaded && selected.has(form.id);
          const updated = formatDay(form.updatedAt);
          return (
            <TableRow key={form.id} data-state={on ? 'selected' : undefined}>
              <TableCell className="w-10">
                {!uploaded && (
                  <Checkbox
                    aria-label={`Select ${form.name}`}
                    checked={on}
                    onCheckedChange={() => onToggle(form.id)}
                  />
                )}
              </TableCell>
              <TableCell className="min-w-0 whitespace-normal">
                <button
                  type="button"
                  onClick={() => actions.onOpen(form)}
                  className="text-left font-medium text-nw-ink hover:text-nw-violet hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                >
                  {form.name}
                </button>
                {form.description && (
                  <p className="mt-0.5 hidden max-w-xl truncate text-[13px] text-nw-text-3 sm:block">
                    {form.description}
                  </p>
                )}
                <p className="mt-0.5 text-[13px] text-nw-text-3 sm:hidden">
                  {[kindOf(form), updated].filter(Boolean).join(' · ')}
                </p>
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <DsPill tone={form.renderer === 'letter' ? 'info' : uploaded ? 'neutral' : 'brand'}>
                  {kindOf(form)}
                </DsPill>
              </TableCell>
              <TableCell className="hidden text-nw-text-2 tabular-nums sm:table-cell">
                {updated}
              </TableCell>
              <TableCell className="text-right">
                <div className="inline-flex items-center gap-1">
                  {actions.canEdit && !uploaded && (
                    <DsButton
                      size="sm"
                      variant="ghost"
                      className="hidden sm:inline-flex"
                      aria-label={`Edit ${form.name}`}
                      onClick={() => actions.onEdit(form)}
                    >
                      Edit
                    </DsButton>
                  )}
                  <RowMenu form={form} {...actions} />
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
