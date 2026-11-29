/** Small dialogs of the screening lists: add a list, screen everyone, add a person to the watchlist. */
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../../../ui/button';
import { Input } from '../../../../../ui/input';
import { Textarea } from '../../../../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import {
  LIST_TYPE_LABELS,
  type ListType,
  type StoredList,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText } from '../../api';
import { useComplianceMutation } from '../../hooks';
import { Field } from '../../parts';
import { Choice } from '../config/configParts';
import { RescreenPanel } from './RescreenPanel';

const TYPES: ReadonlyArray<{ value: ListType; label: string }> = [
  { value: 'sanctions', label: LIST_TYPE_LABELS.sanctions },
  { value: 'pep', label: LIST_TYPE_LABELS.pep },
  { value: 'other', label: LIST_TYPE_LABELS.other },
];

export function AddListDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (list: StoredList) => void;
}) {
  const [form, setForm] = useState({ name: '', publisher: '', type: 'sanctions' as ListType });
  const [error, setError] = useState('');
  const create = useComplianceMutation(complianceApi.createList);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a screening list</DialogTitle>
          <DialogDescription>
            For example a commercial list of politically exposed persons, or another country’s
            sanctions list. You upload its file after adding it.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim()) {
              setError('Give the list a name.');
              return;
            }
            setError('');
            create.mutate(
              { ...form, name: form.name.trim(), publisher: form.publisher.trim() },
              {
                onSuccess: (list) => {
                  toast.success(`${list.name} added. Upload its file next.`);
                  onAdded(list);
                  onClose();
                },
                onError: (err) => setError(errorText(err)),
              },
            );
          }}
        >
          <Field label="Name" htmlFor="new-list-name" error={error}>
            <Input
              id="new-list-name"
              value={form.name}
              maxLength={160}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="For example, Australian sanctions list"
            />
          </Field>
          <Field label="Type" htmlFor="new-list-type">
            <Choice
              id="new-list-type"
              value={form.type}
              options={TYPES}
              onChange={(type) => setForm({ ...form, type })}
            />
          </Field>
          <Field label="Published by" htmlFor="new-list-publisher">
            <Input
              id="new-list-publisher"
              value={form.publisher}
              maxLength={200}
              onChange={(e) => setForm({ ...form, publisher: e.target.value })}
              placeholder="For example, Department of Foreign Affairs and Trade"
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              Add list
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RescreenDialog({ list, onClose }: { list: StoredList; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Screen everyone against {list.name}</DialogTitle>
          <DialogDescription>
            Use this after the list changes. A possible match that is already waiting for a
            decision, or was decided before, is not raised again.
          </DialogDescription>
        </DialogHeader>
        <RescreenPanel listId={list.id} listName={list.name} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AddEntryDialog({ list, onClose }: { list: StoredList; onClose: () => void }) {
  const [form, setForm] = useState({ name: '', idNumber: '', dob: '', details: '' });
  const [error, setError] = useState('');
  const add = useComplianceMutation(
    (entry: { name: string; idNumber?: string; dob?: string; details?: string }) =>
      complianceApi.addListEntry(list.id, entry),
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a person to {list.name}</DialogTitle>
          <DialogDescription>
            People you declined, exited or reported. They are caught as a possible match if they
            apply again.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim()) {
              setError('Enter the person’s name.');
              return;
            }
            setError('');
            add.mutate(
              {
                name: form.name.trim(),
                ...(form.idNumber.trim() ? { idNumber: form.idNumber.trim() } : {}),
                ...(form.dob ? { dob: form.dob } : {}),
                ...(form.details.trim() ? { details: form.details.trim() } : {}),
              },
              {
                onSuccess: () => {
                  toast.success(`${form.name.trim()} added to the list`);
                  onClose();
                },
                onError: (err) => setError(errorText(err)),
              },
            );
          }}
        >
          <Field label="Full name" htmlFor="entry-name" error={error}>
            <Input
              id="entry-name"
              value={form.name}
              maxLength={200}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ID or passport number" hint="Optional." htmlFor="entry-id">
              <Input
                id="entry-id"
                value={form.idNumber}
                maxLength={40}
                onChange={(e) => setForm({ ...form, idNumber: e.target.value })}
              />
            </Field>
            <Field label="Date of birth" hint="Optional." htmlFor="entry-dob">
              <Input
                id="entry-dob"
                type="date"
                value={form.dob}
                onChange={(e) => setForm({ ...form, dob: e.target.value })}
              />
            </Field>
          </div>
          <Field
            label="Why they are on the list"
            hint="Optional. Do not write that a report was made to the FIC."
            htmlFor="entry-details"
          >
            <Textarea
              id="entry-details"
              rows={2}
              maxLength={600}
              value={form.details}
              onChange={(e) => setForm({ ...form, details: e.target.value })}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending}>
              Add person
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
