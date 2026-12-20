/**
 * Rename a pack, or change its forms: every form on the forms page, the
 * pack's own ticked, listed in the order they print. Saving keeps the pack
 * as shown, so a form deleted since the pack was saved leaves it.
 *
 * It opens only once both lists of forms have loaded, so a form that has not
 * loaded yet is never taken out of the pack by mistake.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { DsButton } from '../../../../layout/page';
import { Checkbox } from '../../../../../ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../../../../ui/dialog';
import { Input } from '../../../../../ui/input';
import { Label } from '../../../../../ui/label';
import type { FormPack } from '../../api';
import type { FormDefinition } from '../../types';
import {
  inPrintOrder,
  isArchived,
  kindOf,
  PACK_FORMS_MAX,
  PACK_FORMS_MIN,
  PACK_NAME_MAX,
} from './formLibrary';

interface EditPackDialogProps {
  pack: FormPack;
  /** Every form on the forms page, both lists loaded. */
  forms: FormDefinition[];
  onClose: () => void;
  save: (name: string, formIds: string[]) => Promise<FormPack>;
  onSaved: (pack: FormPack) => void;
}

export function EditPackDialog({ pack, forms, onClose, save, onSaved }: EditPackDialogProps) {
  // The forms one may put in a pack, and an archived one the pack already has.
  const choices = useMemo(
    () => inPrintOrder(forms.filter((form) => !isArchived(form) || pack.formIds.includes(form.id))),
    [forms, pack.formIds],
  );
  const missing = pack.formIds.filter((id) => !forms.some((form) => form.id === id)).length;

  const [name, setName] = useState(pack.name);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(pack.formIds.filter((id) => choices.some((form) => form.id === id))),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const picked = choices.filter((form) => ticked.has(form.id)).map((form) => form.id);
  const trimmed = name.trim();
  const unchanged =
    trimmed === pack.name &&
    picked.length === pack.formIds.length &&
    picked.every((id, at) => pack.formIds[at] === id);
  const tooFew = picked.length < PACK_FORMS_MIN;
  const tooMany = picked.length > PACK_FORMS_MAX;

  const toggle = (id: string) =>
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const close = (open: boolean) => {
    if (!open && !busy) onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || tooFew || tooMany || unchanged || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      onSaved(await save(trimmed, picked));
    } catch (error) {
      setProblem(
        error instanceof Error && error.message
          ? error.message
          : 'The pack could not be saved. Try again.',
      );
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-w-[520px]">
        <DialogTitle>Edit pack</DialogTitle>
        <DialogDescription>
          Rename the pack, or tick the forms it opens. They print in the order listed: the
          practice’s own forms first, then the uploaded PDFs.
        </DialogDescription>
        <form className="flex min-w-0 flex-col gap-4" onSubmit={(event) => void submit(event)}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pack-edit-name">Name</Label>
            <Input
              id="pack-edit-name"
              value={name}
              maxLength={PACK_NAME_MAX}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <fieldset className="min-w-0">
            <legend className="text-sm font-medium text-nw-text-2">Forms</legend>
            <ul className="mt-1.5 max-h-64 divide-y divide-nw-line overflow-y-auto rounded-md border border-nw-line">
              {choices.map((form) => {
                const id = `pack-edit-form-${form.id}`;
                return (
                  // The whole row is the label, at least 44px tall on a phone (§8.6).
                  <li key={form.id} className="flex items-stretch gap-3 px-3">
                    <Checkbox
                      id={id}
                      className="self-center"
                      checked={ticked.has(form.id)}
                      disabled={busy}
                      onCheckedChange={() => toggle(form.id)}
                    />
                    <Label
                      htmlFor={id}
                      className="flex min-h-9 min-w-0 grow cursor-pointer flex-wrap content-center items-baseline gap-x-2 py-2 font-normal max-sm:min-h-[44px]"
                    >
                      <span className="break-words text-nw-ink">{form.name}</span>
                      <span className="text-[12px] text-nw-text-3">
                        {kindOf(form)}
                        {isArchived(form) ? ' · archived' : ''}
                      </span>
                    </Label>
                  </li>
                );
              })}
            </ul>
            <p aria-live="polite" className="mt-1.5 text-[13px] text-nw-text-3">
              {tooFew
                ? `Tick at least ${PACK_FORMS_MIN} forms.`
                : tooMany
                  ? `A pack holds at most ${PACK_FORMS_MAX} forms. Untick ${picked.length - PACK_FORMS_MAX}.`
                  : `${picked.length} forms ticked.`}
            </p>
          </fieldset>
          {missing > 0 && (
            <p role="status" className="ds-notice attn">
              {missing === 1
                ? 'One form in this pack is no longer on the forms page. Saving leaves it out.'
                : `${missing} forms in this pack are no longer on the forms page. Saving leaves them out.`}
            </p>
          )}
          {problem && (
            <div role="alert" className="ds-notice attn">
              {problem}
            </div>
          )}
          <DialogFooter>
            <DsButton type="button" disabled={busy} onClick={onClose}>
              Cancel
            </DsButton>
            <DsButton
              type="submit"
              variant="primary"
              disabled={!trimmed || tooFew || tooMany || unchanged || busy}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {busy ? 'Saving' : 'Save changes'}
            </DsButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
