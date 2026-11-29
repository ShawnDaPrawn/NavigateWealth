/** Add or edit an obligation, and mark one done. */
import { useState } from 'react';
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
import type { Obligation } from '../../../../../shared/compliance';
import { complianceApi, errorText, type ObligationInput } from '../api';
import { useComplianceMutation } from '../hooks';
import { formatDate, today } from '../format';
import { Field } from '../parts';
import { SelectBox } from '../registers/controls';
import {
  FREQUENCY_SUGGESTIONS,
  OWNER_SUGGESTIONS,
  REGULATORS,
  suggestNextDue,
} from './obligations';

const EMPTY: ObligationInput = {
  regulator: 'FSCA',
  name: '',
  frequency: 'Every 12 months',
  owner: 'Key individual',
  nextDue: '',
  lastDone: '',
  evidence: '',
};

export function ObligationDialog({
  obligation,
  onClose,
}: {
  /** Null adds a new one. */
  obligation: Obligation | null;
  onClose: () => void;
}) {
  const [form, setForm] = useState<ObligationInput>(obligation ?? EMPTY);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState('');
  const save = useComplianceMutation(complianceApi.saveObligation);
  const set = <K extends keyof ObligationInput>(key: K, value: ObligationInput[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const nameError = tried && !form.name.trim() ? 'Describe the obligation.' : '';

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{obligation ? 'Edit obligation' : 'Add obligation'}</DialogTitle>
          <DialogDescription>
            A recurring duty to a regulator: what it is, who owns it and when it is next due.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            setError('');
            if (!form.name.trim()) return;
            save.mutate(
              { ...form, name: form.name.trim() },
              {
                onSuccess: () => {
                  toast.success(obligation ? 'Obligation saved' : 'Obligation added');
                  onClose();
                },
                onError: (err) => setError(errorText(err)),
              },
            );
          }}
        >
          <Field label="Obligation" htmlFor="ob-name" error={nameError}>
            <Input
              id="ob-name"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="For example, Submit the annual compliance report"
              maxLength={300}
              aria-invalid={Boolean(nameError)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Regulator" htmlFor="ob-regulator">
              <SelectBox
                id="ob-regulator"
                value={form.regulator}
                onChange={(v) => set('regulator', v as Obligation['regulator'])}
                options={REGULATORS}
              />
            </Field>
            <Field label="How often" htmlFor="ob-frequency" hint="In your own words.">
              <Input
                id="ob-frequency"
                list="ob-frequency-list"
                value={form.frequency}
                onChange={(e) => set('frequency', e.target.value)}
                maxLength={120}
              />
              <datalist id="ob-frequency-list">
                {FREQUENCY_SUGGESTIONS.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </Field>
            <Field label="Owner" htmlFor="ob-owner">
              <Input
                id="ob-owner"
                list="ob-owner-list"
                value={form.owner}
                onChange={(e) => set('owner', e.target.value)}
                maxLength={120}
              />
              <datalist id="ob-owner-list">
                {OWNER_SUGGESTIONS.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </Field>
            <Field label="Next due" htmlFor="ob-next" hint="Leave empty if it has no fixed date.">
              <Input
                id="ob-next"
                type="date"
                value={form.nextDue}
                onChange={(e) => set('nextDue', e.target.value)}
              />
            </Field>
            <Field label="Last done" htmlFor="ob-last">
              <Input
                id="ob-last"
                type="date"
                value={form.lastDone}
                max={today()}
                onChange={(e) => set('lastDone', e.target.value)}
              />
            </Field>
          </div>
          <Field
            label="Evidence"
            htmlFor="ob-evidence"
            hint="A reference number, or where the proof is kept."
          >
            <Textarea
              id="ob-evidence"
              rows={2}
              value={form.evidence}
              onChange={(e) => set('evidence', e.target.value)}
              maxLength={1000}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {obligation ? 'Save changes' : 'Add obligation'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MarkDoneDialog({
  obligation,
  onClose,
}: {
  obligation: Obligation;
  onClose: () => void;
}) {
  const [done, setDone] = useState(today());
  const suggested = suggestNextDue(obligation.frequency, done);
  // The suggestion follows the date done until the person types their own.
  const [nextDue, setNextDue] = useState<string | null>(null);
  const [evidence, setEvidence] = useState('');
  const [error, setError] = useState('');
  const save = useComplianceMutation(complianceApi.saveObligation);
  const next = nextDue ?? suggested;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Mark as done</DialogTitle>
          <DialogDescription>{obligation.name}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            if (!done) {
              setError('Choose the date it was done.');
              return;
            }
            save.mutate(
              { ...obligation, lastDone: done, nextDue: next, evidence: evidence.trim() },
              {
                onSuccess: () => {
                  toast.success(next ? `Marked done. Next due ${formatDate(next)}` : 'Marked done');
                  onClose();
                },
                onError: (err) => setError(errorText(err)),
              },
            );
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date done" htmlFor="od-done">
              <Input
                id="od-done"
                type="date"
                value={done}
                max={today()}
                onChange={(e) => setDone(e.target.value)}
              />
            </Field>
            <Field
              label="Next due"
              htmlFor="od-next"
              hint={
                suggested
                  ? `Suggested from “${obligation.frequency}”.`
                  : 'No date could be worked out from how often it is due. Leave empty if there is none.'
              }
            >
              <Input
                id="od-next"
                type="date"
                value={next}
                onChange={(e) => setNextDue(e.target.value)}
              />
            </Field>
          </div>
          <Field
            label="Evidence"
            htmlFor="od-evidence"
            hint="A reference number, or where the proof is kept."
          >
            <Textarea
              id="od-evidence"
              rows={2}
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              maxLength={1000}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Mark done
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
