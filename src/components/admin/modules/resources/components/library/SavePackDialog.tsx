/**
 * Keep the forms ticked on the forms page as a pack: a name for the set, so
 * the forms open together again in one step, ready to fill from a client and
 * download as one PDF. The forms print in the order listed.
 */
import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { DsButton } from '../../../../layout/page';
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

/** The longest name the server keeps. */
export const PACK_NAME_MAX = 120;

interface SavePackDialogProps {
  /** The forms to keep, in the order they print. */
  forms: FormDefinition[];
  onClose: () => void;
  save: (name: string, formIds: string[]) => Promise<FormPack>;
  /** The pack is kept: say so, and leave the forms page as it was. */
  onSaved: (pack: FormPack) => void;
}

export function SavePackDialog({ forms, onClose, save, onSaved }: SavePackDialogProps) {
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = (open: boolean) => {
    if (!open && !busy) onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const pack = await save(
        trimmed,
        forms.map((form) => form.id),
      );
      onSaved(pack);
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
      <DialogContent className="max-w-[480px]">
        <DialogTitle>Save as a pack</DialogTitle>
        <DialogDescription>
          A pack opens these forms together, ready to fill from one client and download as one PDF.
        </DialogDescription>
        <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pack-name">Name</Label>
            <Input
              id="pack-name"
              value={name}
              maxLength={PACK_NAME_MAX}
              disabled={busy}
              autoFocus
              placeholder="New business Allan Gray"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div>
            <p className="text-sm font-medium text-nw-text-2">
              {forms.length} forms, in the order they print
            </p>
            <ol className="mt-1.5 max-h-48 list-decimal space-y-0.5 overflow-y-auto pl-5 text-sm text-nw-text-2">
              {forms.map((form) => (
                <li key={form.id}>{form.name}</li>
              ))}
            </ol>
          </div>
          {problem && (
            <div role="alert" className="ds-notice attn">
              {problem}
            </div>
          )}
          <DialogFooter>
            <DsButton type="button" disabled={busy} onClick={onClose}>
              Cancel
            </DsButton>
            <DsButton type="submit" variant="primary" disabled={!name.trim() || busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {busy ? 'Saving' : 'Save pack'}
            </DsButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
