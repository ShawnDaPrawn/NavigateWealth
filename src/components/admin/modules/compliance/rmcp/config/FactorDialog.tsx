import { useState } from 'react';
import { Button } from '../../../../../ui/button';
import { Input } from '../../../../../ui/input';
import { NumberInputField } from '../../../../../ui/number-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import type { RmcpFactor } from '../../../../../../shared/compliance';
import { Field } from '../../parts';
import { newId, wholeNumber } from './configHelpers';

/** Add a risk factor, or rename one. */
export function FactorDialog({
  factor,
  onClose,
  onSave,
}: {
  factor: RmcpFactor | null;
  onClose: () => void;
  onSave: (factor: RmcpFactor) => void;
}) {
  const [form, setForm] = useState<RmcpFactor>(
    factor ?? { id: newId('f'), name: '', description: '', weight: 0, questions: [] },
  );
  const [error, setError] = useState('');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{factor ? 'Rename risk factor' : 'Add risk factor'}</DialogTitle>
          <DialogDescription>
            A risk factor groups the questions that measure one kind of risk, such as where a person
            lives or where their money comes from.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim()) {
              setError('Give the factor a name.');
              return;
            }
            onSave({ ...form, name: form.name.trim() });
            onClose();
          }}
        >
          <Field label="Name" htmlFor="factor-name" error={error}>
            <Input
              id="factor-name"
              value={form.name}
              maxLength={120}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="For example, Relationship history"
            />
          </Field>
          <Field label="What it measures" htmlFor="factor-description">
            <Input
              id="factor-description"
              value={form.description}
              maxLength={400}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="One sentence shown to advisers"
            />
          </Field>
          {!factor && (
            <Field
              label="Weight (%)"
              htmlFor="factor-weight"
              hint="Lower another factor’s weight so they still add up to 100%."
            >
              <NumberInputField
                id="factor-weight"
                value={form.weight}
                onValueChange={(v) => setForm({ ...form, weight: wholeNumber(v, 0, 100) })}
              />
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
