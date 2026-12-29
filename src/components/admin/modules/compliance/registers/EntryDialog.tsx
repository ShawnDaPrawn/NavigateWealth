/** Add or edit a register entry. The form is generated from the register's columns. */
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Textarea } from '../../../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { FormErrorBanner } from '../../../layout/page';
import {
  addBusinessDays,
  FIC_DEADLINE_DAYS,
  GIFT_LIMIT_RAND,
  validateEntry,
  type RegisterColumn,
  type RegisterDefinition,
  type RegisterEntry,
} from '../../../../../shared/compliance';
import { midSentence } from '../../../../../shared/formatting/format';
import { complianceApi, errorText } from '../api';
import { useComplianceMutation } from '../hooks';
import { formatDate, formatDateTime } from '../format';
import { Field } from '../parts';
import { usePeople } from '../subjects';
import { SelectBox } from './controls';
import { formatRand, suggestionKind } from './registerHelpers';

function startingValues(definition: RegisterDefinition, entry: RegisterEntry | null) {
  const values: Record<string, string> = {};
  for (const column of definition.columns) {
    values[column.key] =
      entry?.values[column.key] ?? (column.type === 'status' ? (column.options?.[0] ?? '') : '');
  }
  return values;
}

export function EntryDialog({
  definition,
  entry,
  onClose,
}: {
  definition: RegisterDefinition;
  /** Null adds a new entry. */
  entry: RegisterEntry | null;
  onClose: () => void;
}) {
  const [values, setValues] = useState(() => startingValues(definition, entry));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState('');
  const { people } = usePeople();
  const add = useComplianceMutation((v: Record<string, string>) =>
    complianceApi.addEntry(definition.id, v),
  );
  const update = useComplianceMutation((v: Record<string, string>) =>
    complianceApi.updateEntry(definition.id, entry?.id ?? '', v),
  );
  const pending = add.isPending || update.isPending;

  const names = useMemo(
    () => ({
      client: people.filter((p) => p.kind === 'individual').map((p) => p.name),
      staff: people.filter((p) => p.kind === 'staff').map((p) => p.name),
    }),
    [people],
  );
  const missing = tried ? validateEntry(definition, values) : [];
  const set = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }));

  const isFic = definition.id === 'fic-reports';
  const ficDays = FIC_DEADLINE_DAYS[values.type] ?? 15;
  const ficDeadline = isFic && values.found ? addBusinessDays(values.found, ficDays) : '';

  const hint = (column: RegisterColumn): string | undefined => {
    if (column.type === 'money') return 'In rand.';
    if (isFic && column.key === 'deadline') {
      return ficDeadline
        ? `${ficDays} business days from the date found: ${formatDate(ficDeadline)}. Leave empty to use that.`
        : `Leave empty to work it out: ${ficDays} business days from the date found.`;
    }
    return undefined;
  };

  const control = (column: RegisterColumn, id: string, invalid: boolean) => {
    const value = values[column.key] ?? '';
    if (column.type === 'choice' || column.type === 'status') {
      return (
        <SelectBox
          id={id}
          value={value}
          onChange={(v) => set(column.key, v)}
          options={column.options ?? []}
          placeholder={column.type === 'status' ? undefined : 'Choose…'}
          aria-invalid={invalid}
        />
      );
    }
    if (column.type === 'long') {
      return (
        <Textarea
          id={id}
          rows={3}
          value={value}
          onChange={(e) => set(column.key, e.target.value)}
          maxLength={4000}
          aria-invalid={invalid}
        />
      );
    }
    if (column.type === 'date') {
      return (
        <Input
          id={id}
          type="date"
          value={value}
          onChange={(e) => set(column.key, e.target.value)}
          aria-invalid={invalid}
        />
      );
    }
    const kind = suggestionKind(column);
    const listId = kind ? `${id}-list` : undefined;
    return (
      <>
        <Input
          id={id}
          value={value}
          inputMode={column.type === 'money' || column.type === 'number' ? 'decimal' : undefined}
          placeholder={column.type === 'money' ? 'R 0' : undefined}
          list={listId}
          onChange={(e) => set(column.key, e.target.value)}
          maxLength={column.type === 'text' ? 400 : 20}
          autoComplete="off"
          aria-invalid={invalid}
        />
        {kind && (
          <datalist id={listId}>
            {names[kind].map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        )}
      </>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {entry ? 'Edit entry' : `Add to ${midSentence(definition.name)}`}
          </DialogTitle>
          <DialogDescription>
            {definition.basis}. {definition.guidance}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            setError('');
            if (validateEntry(definition, values).length) return;
            // The server works the FIC deadline out for a new entry only.
            const payload =
              isFic && !values.deadline && ficDeadline
                ? { ...values, deadline: ficDeadline }
                : values;
            (entry ? update : add).mutate(payload, {
              onSuccess: () => {
                toast.success(entry ? 'Changes saved' : 'Entry added');
                onClose();
              },
              onError: (err) => setError(errorText(err)),
            });
          }}
        >
          <FormErrorBanner
            count={missing.length}
            action={entry ? 'save the entry' : 'add the entry'}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            {definition.columns.map((column) => {
              const id = `entry-${column.key}`;
              const invalid = missing.includes(column.label);
              return (
                <Field
                  key={column.key}
                  htmlFor={id}
                  label={
                    column.required ? (
                      <>
                        {column.label}{' '}
                        <span className="font-normal text-nw-text-3">(required)</span>
                      </>
                    ) : (
                      column.label
                    )
                  }
                  hint={hint(column)}
                  error={invalid ? `Enter ${midSentence(column.label)}.` : undefined}
                  className={column.type === 'long' ? 'sm:col-span-2' : undefined}
                >
                  {control(column, id, invalid)}
                </Field>
              );
            })}
          </div>

          {definition.id === 'gifts' && (
            <p className="text-[13px] text-nw-text-3">
              The running total for the year is worked out from every entry for the same staff
              member and third party. Over {formatRand(GIFT_LIMIT_RAND)} is flagged.
            </p>
          )}
          {entry && (
            <p className="text-[13px] text-nw-text-3">
              Added by {entry.createdByName || 'unknown'} on {formatDateTime(entry.createdAt)}
              {entry.updatedAt && entry.updatedAt !== entry.createdAt
                ? `. Last changed ${formatDateTime(entry.updatedAt)}`
                : ''}
              .
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving' : entry ? 'Save changes' : 'Add entry'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
