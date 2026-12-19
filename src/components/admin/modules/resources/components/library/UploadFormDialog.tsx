/**
 * Upload a provider's PDF (an Allan Gray or Discovery application, say) to
 * the forms page as it is. The server reads the PDF's boxes and links the ones
 * it recognises to the client record; its page then fills and downloads it.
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
import type { FormTemplateRecord } from '../../../../../../shared/form-prefill/types';

import { MAX_UPLOAD_BYTES, nameFromFile } from './formLibrary';

const isPdf = (file: File) =>
  file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

interface UploadFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  upload: (file: File, name: string) => Promise<FormTemplateRecord>;
  /** The form is uploaded: open its page. */
  onUploaded: (template: FormTemplateRecord) => void;
}

export function UploadFormDialog({
  open,
  onOpenChange,
  upload,
  onUploaded,
}: UploadFormDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setFile(null);
    setName('');
    setProblem(null);
  };

  const close = (next: boolean) => {
    if (busy) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const choose = (picked: File | null) => {
    setProblem(null);
    if (!picked) {
      setFile(null);
      return;
    }
    if (!isPdf(picked)) {
      setFile(null);
      setProblem('Choose a PDF. Other kinds of file cannot be filled from the client record.');
      return;
    }
    if (picked.size > MAX_UPLOAD_BYTES) {
      setFile(null);
      setProblem('Choose a PDF of 10 MB or less.');
      return;
    }
    setFile(picked);
    if (!name.trim()) setName(nameFromFile(picked.name));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !name.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const created = await upload(file, name.trim());
      reset();
      onOpenChange(false);
      onUploaded(created);
    } catch (error) {
      setProblem(
        error instanceof Error && error.message
          ? `The form could not be uploaded: ${error.message}`
          : 'The form could not be uploaded.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-[480px]">
        <DialogTitle>Upload a form</DialogTitle>
        <DialogDescription>
          Add a provider’s PDF as it is. Its boxes are linked to the client record where they can
          be, so it fills with a client’s details like a form built here.
        </DialogDescription>
        <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="upload-form-file">PDF</Label>
            <Input
              id="upload-form-file"
              type="file"
              accept="application/pdf,.pdf"
              disabled={busy}
              onChange={(event) => choose(event.target.files?.[0] ?? null)}
            />
            <span className="ds-meta">A PDF of 10 MB or less.</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="upload-form-name">Name</Label>
            <Input
              id="upload-form-name"
              value={name}
              maxLength={200}
              disabled={busy}
              placeholder="Allan Gray new business application"
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          {problem && (
            <div role="alert" className="ds-notice attn">
              {problem}
            </div>
          )}
          <DialogFooter>
            <DsButton type="button" disabled={busy} onClick={() => close(false)}>
              Cancel
            </DsButton>
            <DsButton type="submit" variant="primary" disabled={!file || !name.trim() || busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {busy ? 'Uploading' : 'Upload'}
            </DsButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
